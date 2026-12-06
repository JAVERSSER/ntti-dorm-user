import "server-only";
import { db } from "./supabase";
import { checkTransaction, type TransactionStatus } from "./payway";
import { monthLabelOf } from "./options";
import { receiptUrl } from "./receipt";

export type PaidResult = {
  reference: string;
  studentName: string;
  room: string;
  monthLabel: string;
  receiptUrl: string;
  amount: number;
  currency: string;
  /** ISO time the payment was recorded. */
  paidAt: string;
};

export type PaymentProgress =
  | { state: "pending"; expiresAt: string }
  | { state: "expired" }
  | { state: "failed"; message: string; title?: string; vars?: Record<string, string> }
  | ({ state: "paid" } & PaidResult);

type TxRow = {
  tran_id: string;
  room: string;
  student_name: string;
  grade: string;
  institution: string;
  for_month: string;
  amount: number | string;
  currency: string;
  status: "pending" | "paid" | "failed";
  submission_id: string | null;
  expires_at: string;
};

function monthLabel(forMonth: string): string {
  return monthLabelOf(forMonth.slice(0, 7));
}

async function paidResult(tx: TxRow, submissionId: string): Promise<PaymentProgress> {
  const { data, error } = await db().from("payment_submissions").select("reference, amount, currency, paid_at, created_at").eq("id", submissionId).single();
  if (error || !data) throw error ?? new Error("submission not found");
  const reference = data.reference as string;
  return {
    state: "paid",
    reference,
    studentName: tx.student_name,
    room: tx.room,
    monthLabel: monthLabel(tx.for_month),
    receiptUrl: receiptUrl(reference),
    amount: Number(data.amount ?? tx.amount),
    currency: (data.currency as string | null) ?? tx.currency,
    paidAt: (data.paid_at ?? data.created_at) as string,
  };
}

/**
 * Check a PayWay transaction and, once PayWay says it is paid, record it as a
 * payment submission. Safe to call many times and at the same time (the page
 * polls it, the PayWay callback and the daily job call it too).
 *
 * The right amount → "approved". A different amount → "pending" (waiting review),
 * so the money PayWay received is never lost and the office decides.
 * Pass recheckFailed to ask PayWay again about a QR already marked failed.
 * simulatePaid (test mode only, see simulatePayment) skips asking PayWay and
 * records the QR as paid in full, marked TEST, through the same steps.
 */
export async function syncPayment(tranId: string, opts: { recheckFailed?: boolean; simulatePaid?: boolean } = {}): Promise<PaymentProgress | null> {
  const supabase = db();
  const { data: tx, error } = await supabase.from("payway_transactions").select("*").eq("tran_id", tranId).maybeSingle<TxRow>();
  if (error) throw error;
  if (!tx) return null;

  if (tx.status === "paid" && tx.submission_id) return paidOrReview(tx, tx.submission_id);
  if (tx.status === "failed" && !opts.recheckFailed) return { state: "failed", message: NOT_COMPLETED };

  const status: TransactionStatus = opts.simulatePaid
    ? { state: "paid", amount: Number(tx.amount), currency: tx.currency, apv: "TEST" }
    : await checkTransaction(tranId);

  // Remember when an expired QR was last asked about, so the cleanup knows it was checked
  // after expiry (an open QR is polled every few seconds, so only expired ones are noted).
  if (Date.parse(tx.expires_at) < Date.now()) {
    const noted = await supabase.from("payway_transactions").update({ last_checked_at: new Date().toISOString() }).eq("tran_id", tranId);
    if (noted.error) console.warn("[payway] last_checked_at", noted.error.message); // column missing before the migration: not fatal
  }

  if (status.state === "pending") {
    if (tx.status === "failed") return { state: "failed", message: NOT_COMPLETED };
    // A little grace after expiry: a payment made in the last seconds may still be confirming.
    return Date.parse(tx.expires_at) + 60_000 < Date.now() ? { state: "expired" } : { state: "pending", expiresAt: tx.expires_at };
  }
  if (status.state === "failed") {
    await supabase.from("payway_transactions").update({ status: "failed" }).eq("tran_id", tranId).eq("status", "pending");
    return { state: "failed", message: NOT_COMPLETED };
  }

  const expected = Number(tx.amount);
  const currency = status.currency.toUpperCase();
  const matches = currency === tx.currency.toUpperCase() && Math.abs(status.amount - expected) <= 0.001;
  const apv = status.apv ? ` · APV ${status.apv}` : "";
  if (!matches) {
    console.error("[payway] amount mismatch: saved for office review", { tranId, expected, got: status.amount, currency });
  }

  const now = new Date().toISOString();
  const insert = await supabase
    .from("payment_submissions")
    .insert({
      room: tx.room,
      student_name: tx.student_name,
      grade: tx.grade,
      institution: tx.institution,
      for_month: tx.for_month,
      slip_path: null,
      status: matches ? "approved" : "pending",
      reviewed_at: matches ? now : null,
      admin_note: (opts.simulatePaid
        ? `TEST PAYMENT (simulated, no money received) · ${expected.toFixed(2)} ${tx.currency}`
        : matches
        ? `Paid with ABA PayWay KHQR · ${expected.toFixed(2)} ${tx.currency}${apv}`
        : `CHECK AMOUNT: PayWay received ${status.amount.toFixed(2)} ${currency}, the fee was ${expected.toFixed(2)} ${tx.currency}${apv}. Approve, or refund and reject.`),
      // What was really received (a currency the table does not know is noted above, the fee's currency kept here).
      amount: matches ? expected : status.amount,
      currency: currency === "USD" || currency === "KHR" ? currency : tx.currency,
      payway_tran_id: tranId,
      payway_apv: status.apv || null,
      paid_at: now,
    })
    .select("id")
    .single();

  let submissionId = insert.data?.id as string | undefined;
  if (insert.error) {
    // 23505: another request recorded this transaction first; use that row.
    if (insert.error.code !== "23505") throw insert.error;
    const existing = await supabase.from("payment_submissions").select("id").eq("payway_tran_id", tranId).single();
    if (existing.error) throw existing.error;
    submissionId = existing.data.id as string;
  }

  await supabase.from("payway_transactions").update({ status: "paid", submission_id: submissionId }).eq("tran_id", tranId);
  return paidOrReview(tx, submissionId!);
}

const NOT_COMPLETED = "This payment was not completed. Please create a new QR.";

/** "paid" for an approved payment; for one waiting review (wrong amount), tell the student the office will check it. */
async function paidOrReview(tx: TxRow, submissionId: string): Promise<PaymentProgress> {
  const { data, error } = await db().from("payment_submissions").select("reference, status").eq("id", submissionId).single();
  if (error || !data) throw error ?? new Error("submission not found");
  if (data.status === "pending") {
    return {
      state: "failed",
      title: "Payment received: waiting for the office",
      message: "We received your payment, but the amount is different from the monthly fee. The dormitory office will check it. Your reference is {reference}.",
      vars: { reference: data.reference as string },
    };
  }
  if (data.status === "rejected") {
    return {
      state: "failed",
      title: "Payment not accepted by the office",
      message: "The dormitory office did not accept this payment (reference {reference}). Please contact the office about a refund.",
      vars: { reference: data.reference as string },
    };
  }
  return paidResult(tx, submissionId);
}

/** Escape a value for an exact, case-insensitive ILIKE match. */
export function ilikeExact(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export type StudentMonth = { room: string; studentName: string; forMonth: string /* YYYY-MM-01 */ };

/**
 * Comparison key for a person's name: case, extra spaces and word order are
 * ignored, so "Sok Dara", "sok  dara" and "Dara Sok" are the same student.
 */
export function nameKey(name: string): string {
  return name.toLowerCase().split(/\s+/).filter(Boolean).sort().join(" ");
}

/**
 * An ABA PayWay payment of this student's for this month that is waiting for the office
 * (PayWay received a different amount from the fee). While one exists, no new QR is made,
 * so the student does not pay a second time before the office decides.
 */
export async function findWaitingReview(q: StudentMonth): Promise<{ reference: string } | null> {
  const { data, error } = await db()
    .from("payment_submissions")
    .select("reference, student_name")
    .eq("status", "pending")
    .not("payway_tran_id", "is", null)
    .eq("for_month", q.forMonth)
    .ilike("room", ilikeExact(q.room))
    .limit(1000);
  if (error) throw error;
  const key = nameKey(q.studentName);
  const hit = data.find((r) => nameKey(r.student_name as string) === key);
  return hit ? { reference: hit.reference as string } : null;
}

/** The approved payment this student already has for this month, if any. */
export async function findPaidForMonth(q: StudentMonth): Promise<{ reference: string } | null> {
  const { data, error } = await db()
    .from("payment_submissions")
    .select("reference, student_name")
    .eq("status", "approved")
    .eq("for_month", q.forMonth)
    .ilike("room", ilikeExact(q.room))
    .limit(1000);
  if (error) throw error;
  const key = nameKey(q.studentName);
  const hit = data.find((r) => nameKey(r.student_name as string) === key);
  return hit ? { reference: hit.reference as string } : null;
}

/**
 * The resident list's spelling of a name typed for this room, or the typed
 * name itself when nobody in that room matches it.
 */
export async function rosterName(room: string, typed: string): Promise<string> {
  const { data, error } = await db().from("dorm_residents").select("full_name").eq("is_active", true).ilike("room", ilikeExact(room)).limit(500);
  if (error) {
    console.error("[roster name]", error.message); // the list is optional: keep what was typed
    return typed;
  }
  const key = nameKey(typed);
  return (data.find((r) => nameKey(r.full_name as string) === key)?.full_name as string | undefined) ?? typed;
}

/** How far back unconfirmed QRs are re-checked with PayWay (the admin cleanup deletes them after 7 days). */
const RECHECK_DAYS = 3;
/** QRs checked with PayWay at the same time. */
const SYNC_BATCH = 5;

/**
 * Re-check QRs that are still "pending" in our database. A student may pay and
 * close the page before it sees the payment (and without a public callback URL
 * PayWay cannot tell us), so this records any such payment. Pass a student and
 * month to check only theirs; without it, every recent pending QR is checked.
 * Returns how many were found paid.
 */
export async function syncPendingPayments(only?: StudentMonth, opts: { budgetMs?: number } = {}): Promise<number> {
  const since = new Date(Date.now() - RECHECK_DAYS * 24 * 60 * 60 * 1000).toISOString();
  // Failed ones too: only a definite "no" from PayWay marks a QR failed, but ask again to be sure.
  let query = db().from("payway_transactions").select("tran_id, student_name").in("status", ["pending", "failed"]).gte("created_at", since);
  if (only) {
    query = query.eq("for_month", only.forMonth).ilike("room", ilikeExact(only.room));
  }
  // One student has only a few real QRs: their newest 10 are enough.
  const { data: rows, error } = await query.order("created_at", { ascending: !only }).limit(only ? 50 : 500);
  if (error) throw error;
  const key = only && nameKey(only.studentName);
  const data = key ? rows.filter((r) => nameKey(r.student_name as string) === key).slice(0, 10) : rows;

  // A few at a time, and stop before the time budget runs out (the next run continues).
  const deadline = Date.now() + (opts.budgetMs ?? 45_000);
  let paid = 0;
  for (let i = 0; i < data.length && Date.now() < deadline; i += SYNC_BATCH) {
    const results = await Promise.allSettled(data.slice(i, i + SYNC_BATCH).map((row) => syncPayment(row.tran_id as string, { recheckFailed: true })));
    results.forEach((r, j) => {
      if (r.status === "fulfilled" && r.value?.state === "paid") paid++;
      if (r.status === "rejected") console.error("[sync pending]", data[i + j].tran_id, (r.reason as Error).message); // try again next time
    });
  }
  return paid;
}

export type OpenQr = { tranId: string; deeplink: string | null; expiresAt: string };

/**
 * The first QR this student made for this month that has not expired yet. It is always
 * shown again instead of making a new one, so a student never has two QRs that can both
 * be paid (and pressing the button many times never fills the database or uses up PayWay).
 * A changed grade or school is saved on that QR, so the payment is recorded with the new one.
 * Only a changed monthly fee makes a new QR: the old one asks for the wrong amount.
 */
export async function findOpenQr(q: StudentMonth & { grade: string; institution: string; amount: number }): Promise<OpenQr | null> {
  const { data, error } = await db()
    .from("payway_transactions")
    .select("tran_id, student_name, grade, institution, amount, deeplink, expires_at")
    .eq("status", "pending")
    .eq("for_month", q.forMonth)
    .ilike("room", ilikeExact(q.room))
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw error;
  const key = nameKey(q.studentName);
  const hit = data.find((r) => nameKey(r.student_name as string) === key && Math.abs(Number(r.amount) - q.amount) < 0.001);
  if (!hit) return null;

  if (hit.grade !== q.grade || hit.institution !== q.institution) {
    const saved = await db().from("payway_transactions").update({ grade: q.grade, institution: q.institution }).eq("tran_id", hit.tran_id).eq("status", "pending");
    if (saved.error) throw saved.error;
  }
  return { tranId: hit.tran_id as string, deeplink: (hit.deeplink as string | null) ?? null, expiresAt: hit.expires_at as string };
}

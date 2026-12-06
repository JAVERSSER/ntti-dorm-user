"use server";

import { db } from "@/lib/supabase";
import { env } from "@/lib/env";
import { getGrades, getMonthlyFee, getPaymentSchedule, type PaymentSchedule } from "@/lib/form-data";
import { createKhqr, newTranId } from "@/lib/payway";
import { getT } from "@/i18n/server";
import { findOpenQr, findPaidForMonth, findWaitingReview, ilikeExact, nameKey, rosterName, syncPayment, syncPendingPayments, type PaymentProgress } from "@/lib/payments";
import { burst, clientIp, qrQuota } from "@/lib/rate-limit";
import { qrLockKey, tryQrLock } from "@/lib/qr-lock";

const TOO_MANY = "Too many payment QRs were made. Please wait a few minutes and try again.";
const STILL_CREATING = "Your payment QR is still being created. Please wait a moment, then tap the button again.";
/** How long a second request for the same student waits for the first one's QR. */
const LOCK_WAIT_MS = 20_000;
const LOCK_POLL_MS = 800;

type Field = "room" | "month" | "student_name" | "grade" | "institution";

export type StartState =
  | { status: "idle" }
  | { status: "error"; message: string; title?: string; fields?: Partial<Record<Field, string>>; detail?: string }
  | { status: "qr"; tranId: string; amount: number; monthLabel: string; studentName: string; qrImageUrl: string; deeplink: string | null; expiresAt: string };

/**
 * The technical reason for a failure, shown on the page only while the app runs
 * against the PayWay sandbox (a test deployment), so problems can be found
 * without access to the server logs. Never shown with real PayWay.
 */
function testDetail(error: unknown): string | undefined {
  const base = process.env.PAYWAY_BASE_URL ?? "";
  const testing = process.env.NODE_ENV !== "production" || /sandbox/i.test(base) || !base;
  if (!testing) return undefined;
  const e = error as { message?: string; code?: string; details?: string } | null;
  return [e?.message, e?.code, e?.details].filter(Boolean).join(" | ").slice(0, 400) || String(error);
}

function text(formData: FormData, key: string): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
}

/** URL PayWay calls when the QR is paid. Only a public https address works, so localhost gets none (the page polls instead). */
function callbackUrl(): string | null {
  const base = env.appUrl;
  if (!base || !base.startsWith("https://")) return null;
  const token = env.paywayCallbackToken;
  return `${base}/api/payway/callback${token ? `?token=${encodeURIComponent(token)}` : ""}`;
}

/** Step 1 → 2: check the student's details, then create a one-time KHQR for the monthly fee. */
/**
 * Bump when the KHQR card's look changes (src/lib/khqr-card.tsx). Browsers keep
 * each QR image for an hour and a still-open QR is shown again with the same
 * transaction id, so a new look needs a new URL to show up.
 */
const QR_CARD_VERSION = 3;

function qrImageUrl(tranId: string) {
  return `/qr/${tranId}?v=${QR_CARD_VERSION}`;
}

export async function startPayment(_prev: StartState, formData: FormData): Promise<StartState> {
  // Honeypot: real people never fill this hidden field.
  if (text(formData, "website")) return { status: "error", message: "Could not continue. Please try again." };

  const room = text(formData, "room");
  const month = text(formData, "month");
  const typedName = text(formData, "student_name");
  const grade = text(formData, "grade");
  const institution = text(formData, "institution");

  // What the admin allows today (Settings → Payment schedule).
  let schedule: PaymentSchedule;
  try {
    schedule = await getPaymentSchedule();
  } catch (error) {
    console.error("[start] schedule", (error as Error).message);
    return { status: "error", message: "Server error. Please try again in a moment." };
  }
  // Closed: the admin's contact message (Settings → Payment schedule), shown as written.
  if (schedule.months.length === 0) return { status: "error", message: schedule.closedMessage, title: "Payments are closed right now" };

  const fields: Partial<Record<Field, string>> = {};
  if (!room) fields.room = "Please choose your room.";
  if (!schedule.months.some((m) => m.value === month)) fields.month = "Please choose the month you are paying for.";
  if (typedName.length < 2 || typedName.length > 120) fields.student_name = "Please enter your full name.";
  if (!grade || !(await getGrades()).includes(grade)) fields.grade = "Please choose your grade.";
  if (!institution) fields.institution = "Please choose where you study.";
  if (Object.keys(fields).length) return { status: "error", message: "Please check the highlighted fields.", fields };

  // Quick limit before any database or PayWay work.
  const ip = await clientIp();
  // Per IP it is generous (a shared dormitory Wi-Fi is one IP); the per-student limits come later.
  if (!burst(`start:${ip}`, 200, 60_000)) return { status: "error", message: TOO_MANY };

  const supabase = db();
  const [roomRow, instRow, fee] = await Promise.all([
    supabase.from("rooms").select("name").eq("is_active", true).eq("name", room).maybeSingle(),
    supabase.from("institutions").select("code").eq("is_active", true).eq("code", institution).maybeSingle(),
    getMonthlyFee().catch((e: Error) => (console.error("[start] fee", e.message), undefined)),
  ]);
  if (roomRow.error || instRow.error || fee === undefined) {
    console.error("[start] lookup", roomRow.error ?? instRow.error);
    return { status: "error", message: "Server error. Please try again in a moment." };
  }
  if (!roomRow.data || !instRow.data) {
    return {
      status: "error",
      message: "Please check the highlighted fields.",
      fields: {
        ...(!roomRow.data && { room: "This room is not available. Refresh the page." }),
        ...(!instRow.data && { institution: "This school is not available. Refresh the page." }),
      },
    };
  }
  if (fee === null) return { status: "error", message: "The dormitory fee is not set yet. Please contact the dormitory office." };

  const monthLabel = schedule.months.find((m) => m.value === month)?.label ?? month;
  // A typed name that matches someone in this room's resident list is saved as the list spells it.
  const studentName = await rosterName(roomRow.data.name as string, typedName);

  // Already paid this month? First record any earlier QR of theirs that was paid
  // but never confirmed (page closed too soon), then look for an approved payment.
  const who = { room, studentName, forMonth: `${month}-01` };
  try {
    await syncPendingPayments(who);
    const already = await findPaidForMonth(who);
    if (already) {
      return {
        status: "error",
        message: (await getT())(
          "{name} has already paid for {month} (reference {reference}). You do not need to pay again. Contact the dormitory office if this is wrong.",
          { name: studentName, month: (await getT()).date(monthLabel), reference: already.reference },
        ),
      };
    }

    // PayWay received a different amount from them for this month: the office decides first.
    const waiting = await findWaitingReview(who);
    if (waiting) {
      return {
        status: "error",
        message: (await getT())(
          "{name} already paid for {month} (reference {reference}), but the amount is different from the monthly fee. The dormitory office is checking it. Please do not pay again; contact the office if you have questions.",
          { name: studentName, month: (await getT()).date(monthLabel), reference: waiting.reference },
        ),
      };
    }

    // A QR of theirs that can still be paid: show it again instead of making another.
    const openQr = async (): Promise<StartState | null> => {
      const open = await findOpenQr({ ...who, grade, institution, amount: fee });
      return open
        ? { status: "qr", tranId: open.tranId, amount: fee, monthLabel, studentName, qrImageUrl: qrImageUrl(open.tranId), deeplink: open.deeplink, expiresAt: open.expiresAt }
        : null;
    };
    const existing = await openQr();
    if (existing) return existing;

    // Only one request at a time makes this student's QR (a double tap or a retry on a slow
    // connection would otherwise make two). The others wait and get the same QR.
    const lockKey = qrLockKey(who);
    let lock = await tryQrLock(lockKey);
    const waitUntil = Date.now() + LOCK_WAIT_MS;
    while (!lock) {
      if (Date.now() > waitUntil) return { status: "error", message: STILL_CREATING };
      await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
      const made = await openQr();
      if (made) return made;
      lock = await tryQrLock(lockKey); // the other request failed and let go: make it here
    }

    try {
      // The other request may have saved its QR between our first look and the lock.
      const made = await openQr();
      if (made) return made;

      const key = nameKey(studentName);
      const quota = await qrQuota(ip, { forMonth: who.forMonth, roomPattern: ilikeExact(room), nameMatches: (n) => nameKey(n) === key });
      if (!quota.ok) return { status: "error", message: quota.message };

      return await createQr({ room, studentName, grade, institution, month, monthLabel, fee, ip });
    } finally {
      await lock.release();
    }
  } catch (error) {
    console.error("[start] already paid check", (error as Error).message);
    return { status: "error", message: "Server error. Please try again in a moment." };
  }
}

/** Asks PayWay for a new KHQR and saves it. Called only while holding the student's QR lock. */
async function createQr(q: { room: string; studentName: string; grade: string; institution: string; month: string; monthLabel: string; fee: number; ip: string }): Promise<StartState> {
  const { room, studentName, grade, institution, month, monthLabel, fee, ip } = q;
  const supabase = db();
  const tranId = newTranId();
  const lifetime = env.paywayQrLifetimeMinutes;

  let qr;
  try {
    // The item name PayWay shows for this payment, in the payer's language (sent base64-encoded, so Khmer is safe).
    const t = await getT();
    const description = t("Dormitory fee {month} - Room {room}", { month: t.date(monthLabel), room });
    qr = await createKhqr({ tranId, amount: fee, description, callbackUrl: callbackUrl(), lifetimeMinutes: lifetime });
  } catch (error) {
    console.error("[start] payway", (error as Error).message);
    return { status: "error", message: "Could not create the payment QR. Please try again in a moment.", detail: testDetail(error) };
  }

  const expiresAt = new Date(Date.now() + lifetime * 60_000).toISOString();
  const { error } = await supabase.from("payway_transactions").insert({
    tran_id: tranId,
    room,
    student_name: studentName,
    grade,
    institution,
    for_month: `${month}-01`,
    amount: fee,
    currency: "USD",
    qr_string: qr.qrString, // the QR is drawn from this; PayWay's picture is not stored
    deeplink: qr.deeplink,
    expires_at: expiresAt,
    client_ip: ip === "unknown" ? null : ip,
  });
  if (error) {
    console.error("[start] insert", error);
    return { status: "error", message: "Could not create the payment QR. Please try again in a moment.", detail: testDetail(error) };
  }

  return { status: "qr", tranId, amount: fee, monthLabel, studentName, qrImageUrl: qrImageUrl(tranId), deeplink: qr.deeplink, expiresAt };
}

/** Polled by the page while the QR is shown. */
export async function checkPayment(tranId: string): Promise<PaymentProgress> {
  if (typeof tranId !== "string" || !/^[A-Z0-9]{1,20}$/.test(tranId)) return { state: "failed", message: "Unknown payment." };
  // The page polls every few seconds; far more than that is not a real visitor. Ask them to wait.
  // Limited per QR, so students sharing one Wi-Fi (one IP) do not slow each other down,
  // with a high per-IP ceiling (a whole dormitory polling at once) against floods.
  const busy: PaymentProgress = { state: "pending", expiresAt: new Date(Date.now() + 60_000).toISOString() };
  if (!burst(`check-tx:${tranId}`, 40, 60_000)) return busy;
  if (!burst(`check:${await clientIp()}`, 6000, 60_000)) return busy;
  try {
    return (await syncPayment(tranId)) ?? { state: "failed", message: "Unknown payment." };
  } catch (error) {
    console.error("[check]", (error as Error).message);
    // Temporary problem (network, PayWay busy): the page simply asks again.
    return { state: "pending", expiresAt: new Date(Date.now() + 60_000).toISOString() };
  }
}

/**
 * Test mode only (PAYMENT_TEST_MODE=true, never in production): record this QR
 * as paid, as if the student had scanned and paid it, without PayWay. Runs the
 * real recording steps, so the payment, the receipt and the admin pages can be
 * tried. The payment is marked TEST (APV "TEST", admin note).
 */
export async function simulatePayment(tranId: string): Promise<PaymentProgress> {
  if (!env.paymentTestMode) return { state: "failed", message: "Test mode is off." };
  if (typeof tranId !== "string" || !/^[A-Z0-9]{1,20}$/.test(tranId)) return { state: "failed", message: "Unknown payment." };
  try {
    return (await syncPayment(tranId, { simulatePaid: true })) ?? { state: "failed", message: "Unknown payment." };
  } catch (error) {
    console.error("[simulate]", (error as Error).message);
    return { state: "failed", message: (error as Error).message };
  }
}

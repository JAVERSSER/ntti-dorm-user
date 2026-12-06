import "server-only";
import { db } from "@/lib/supabase";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function formatMonth(forMonth: string) {
  const [y, m] = forMonth.split("-").map(Number);
  return `${MONTH_NAMES[m - 1] ?? ""} ${y}`;
}

function formatAmount(amount: number, currency: string) {
  return currency.toUpperCase() === "USD"
    ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount)
    : `${amount.toLocaleString("en-US")} ${currency}`;
}

function formatTime(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Phnom_Penh" }).format(new Date(iso));
}

function formatDay(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Phnom_Penh" }).format(new Date(iso));
}

export type ReceiptData = {
  reference: string;
  /** Approved (PayWay payments are approved on the spot). */
  confirmed: boolean;
  /** Not accepted by the office (e.g. the extra one when paid twice). */
  rejected: boolean;
  isLate: boolean;
  amount: string | null;
  /** [label, value] rows, labels in English (translate on the page). */
  rows: [string, string][];
  /** Small line at the bottom of the receipt, in English. */
  footer: string;
};

/**
 * One payment's receipt details, shared by the receipt image (/receipt/[reference])
 * and the receipt page (/receipt/[reference]/view), so both always say the same.
 * Null when there is no such payment; throws on a database error.
 */
/** Receipt rows whose value is a date or month (shown with Khmer month names and digits in Khmer). */
export const DATE_ROWS = new Set(["Month", "Date", "Submitted"]);

export async function loadReceipt(reference: string): Promise<ReceiptData | null> {
  const { data, error } = await db()
    .from("payment_submissions")
    // "*": is_cash / is_late exist only after the late and cash payment migrations.
    .select("*")
    .eq("reference", reference)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  const confirmed = data.status === "approved";
  const amount = data.amount != null ? formatAmount(Number(data.amount), (data.currency as string | null) ?? "USD") : null;
  // Added by the office by hand: cash, bank transfer, or other (manual_method; older rows only is_cash).
  const manual = (data.manual_method as string | null | undefined) ?? (data.is_cash === true ? "cash" : null);
  const isLate = data.is_late === true;
  const method = manual === "cash" ? "Cash" : manual === "bank" ? "Bank transfer" : manual === "other" ? "Other" : data.payway_tran_id ? "ABA KHQR" : "Bank transfer";
  const rows: [string, string][] = [
    ["Resident", data.student_name as string],
    ["Room", data.room as string],
    ["Month", formatMonth(String(data.for_month))],
    // Cash is recorded by the day it was received, so no time of day.
    [data.paid_at ? "Date" : "Submitted", manual ? formatDay(data.paid_at as string) : formatTime((data.paid_at ?? data.created_at) as string)],
    ["Paid via", isLate ? `${method} · late` : method],
    // Cash: the office's receipt number (C-2026-0001), given by the database.
    ...(typeof data.receipt_no === "string" && data.receipt_no ? [["Receipt no.", data.receipt_no] as [string, string]] : []),
    ["Reference", data.reference as string],
  ];
  const rejected = data.status === "rejected";
  const footer = rejected
    ? "Please contact the dormitory office about this payment."
    : !confirmed
    ? "The dormitory office will check your payment."
    : manual
      ? manual === "cash"
        ? "Paid in cash · received by the dormitory office"
        : "Payment recorded by the dormitory office"
      : data.payway_tran_id
        ? "Paid with ABA KHQR · confirmed by ABA PayWay"
        : "Approved by the dormitory office";

  return { reference: data.reference as string, confirmed, rejected, isLate, amount, rows, footer };
}

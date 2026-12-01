/** Fallback grades, used only if the admin-managed "grades" table cannot be read. */
export const GRADES = ["Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "C1", "C2", "C3"] as const;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** A month open for payment: value YYYY-MM, label "December 2026", closes = last day to pay (YYYY-MM-DD). */
/** Shown when a month's payment time has ended or payments are closed, until an admin sets other text. */
export const DEFAULT_CLOSED_MESSAGE = "សូមទាក់ទងមកលោក គ្រូ 069297337";

export type PayableMonth = { value: string; label: string; closes: string; note: string | null };

/** An admin-set window for one month: residents can pay for `month` from `opens` to `closes` (inclusive). */
export type PaymentPeriod = { month: string; opens: string; closes: string; note?: string | null };

const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Keep only well-formed entries from app_settings.payment_periods. */
export function parsePeriods(raw: unknown): PaymentPeriod[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p) => {
    const { month, opens, closes, note } = (p ?? {}) as Record<string, unknown>;
    return typeof month === "string" && YM.test(month) && typeof opens === "string" && YMD.test(opens) && typeof closes === "string" && YMD.test(closes) && opens <= closes
      ? [{ month, opens, closes, note: typeof note === "string" && note.trim() ? note.trim().slice(0, 300) : null }]
      : [];
  });
}

/** "2026-12" → "December 2026". */
export function monthLabelOf(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** YYYY-MM moved by `ahead` months. */
function shiftMonth(ym: string, ahead: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + ahead, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * The default schedule for a month nobody scheduled one by one (Settings → Payment
 * schedule → Default). Example: opens on the 25th of the month before, closes on
 * the 10th of the month. A day past the end of a short month means its last day.
 */
export type PaymentDefault = {
  opensDay: number;
  opensIn: "previous" | "same";
  closesDay: number;
  closesIn: "same" | "next";
  note: string | null;
};

/**
 * Used until an admin sets a default: each month opens on the 3rd and closes on the
 * 2nd of the next month (November is 3 Nov – 2 Dec; the 3rd starts the new payment
 * month). No gap and no overlap between months. Keep the admin and user apps in step.
 */
export const BUILT_IN_DEFAULT: PaymentDefault = { opensDay: 3, opensIn: "same", closesDay: 2, closesIn: "next", note: null };

const dayOk = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 31;

/** app_settings.payment_default, or the built-in default when it is missing or broken. */
export function parseDefault(raw: unknown): PaymentDefault {
  const d = (raw ?? {}) as Record<string, unknown>;
  if (!dayOk(d.opensDay) || !dayOk(d.closesDay) || (d.opensIn !== "previous" && d.opensIn !== "same") || (d.closesIn !== "same" && d.closesIn !== "next")) {
    return BUILT_IN_DEFAULT;
  }
  const note = typeof d.note === "string" && d.note.trim() ? d.note.trim().slice(0, 300) : null;
  return { opensDay: d.opensDay, opensIn: d.opensIn, closesDay: d.closesDay, closesIn: d.closesIn, note };
}

/** Day `day` of YYYY-MM as YYYY-MM-DD, or the month's last day if it is shorter. */
function dayIn(ym: string, day: number): string {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/** The window the default gives month `ym`. */
function defaultPeriod(ym: string, def: PaymentDefault = BUILT_IN_DEFAULT): PaymentPeriod {
  return {
    month: ym,
    opens: dayIn(def.opensIn === "previous" ? shiftMonth(ym, -1) : ym, def.opensDay),
    closes: dayIn(def.closesIn === "next" ? shiftMonth(ym, 1) : ym, def.closesDay),
    note: def.note,
  };
}

/** The window for `ym`: the admin's for that month, or the default. */
function periodFor(ym: string, periods: PaymentPeriod[], def: PaymentDefault): PaymentPeriod {
  return periods.find((x) => x.month === ym) ?? defaultPeriod(ym, def);
}

/**
 * The payment month residents are in on `today`, which follows the schedule, not the
 * calendar: with "3rd → 3rd of the next month", 1 December is still in November.
 * It is the earliest month whose window is open today; if none is open, the latest
 * month whose window has started; otherwise the calendar month.
 */
export function currentPayMonth(today: string, periods: PaymentPeriod[], def: PaymentDefault = BUILT_IN_DEFAULT): string {
  const cal = today.slice(0, 7);
  const windows = [-1, 0, 1].map((ahead) => periodFor(shiftMonth(cal, ahead), periods, def));
  const open = windows.find((p) => p.opens <= today && today <= p.closes);
  if (open) return open.month;
  const started = windows.filter((p) => p.opens <= today).pop();
  return started?.month ?? cal;
}

/**
 * Months a resident may pay for on `today` (YYYY-MM-DD, Phnom Penh time).
 * A month the admin scheduled is open from its open day to its close day; any
 * other month follows the default schedule. Only this month and next month,
 * this month first (the usual choice). Values are YYYY-MM.
 * Computed on the server and checked again on submit.
 */
export function payableMonths(today: string, periods: PaymentPeriod[] = [], def: PaymentDefault = BUILT_IN_DEFAULT): PayableMonth[] {
  const current = currentPayMonth(today, periods, def);
  // Residents pay only for this month or next month (payment months, see currentPayMonth).
  return [0, 1]
    .map((ahead) => periodFor(shiftMonth(current, ahead), periods, def))
    .filter((p) => p.opens <= today && today <= p.closes)
    .map((p) => ({ value: p.month, label: monthLabelOf(p.month), closes: p.closes, note: p.note ?? null }));
}

/**
 * One month on the payment form's month picker.
 * state: "open" = can pay now, "soon" = opens later (on `opens`), "closed" = its last day has passed.
 */
export type MonthChoice = {
  value: string;
  label: string;
  when: "this" | "next";
  opens: string;
  closes: string;
  note: string | null;
  state: "open" | "soon" | "closed";
};

/** The months shown on the payment form: this month and next month. Only "open" ones can be chosen. */
export function monthChoices(today: string, periods: PaymentPeriod[] = [], def: PaymentDefault = BUILT_IN_DEFAULT): MonthChoice[] {
  const current = currentPayMonth(today, periods, def);
  const list: [MonthChoice["when"], number][] = [["this", 0], ["next", 1]];
  return list.map(([when, ahead]) => {
    const p = periodFor(shiftMonth(current, ahead), periods, def);
    const state: MonthChoice["state"] = today < p.opens ? "soon" : today > p.closes ? "closed" : "open";
    return { value: p.month, label: monthLabelOf(p.month), when, opens: p.opens, closes: p.closes, note: p.note ?? null, state };
  });
}

/** When no month is open: the next month to open after `today` (scheduled or default), if any. */
export function nextOpening(today: string, periods: PaymentPeriod[], def: PaymentDefault = BUILT_IN_DEFAULT): { month: string; label: string; opens: string; note: string | null } | null {
  const current = currentPayMonth(today, periods, def);
  const next = [0, 1, 2]
    .map((ahead) => periodFor(shiftMonth(current, ahead), periods, def))
    .filter((p) => p.opens > today)
    .sort((a, b) => a.opens.localeCompare(b.opens))[0];
  return next ? { month: next.month, label: monthLabelOf(next.month), opens: next.opens, note: next.note ?? null } : null;
}

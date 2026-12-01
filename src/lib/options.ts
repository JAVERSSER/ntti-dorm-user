/** Fallback grades, used only if the admin-managed "grades" table cannot be read. */
export const GRADES = ["Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "C1", "C2", "C3"] as const;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * For this many days at the start of a month, a resident may still pay for the
 * previous month (e.g. paying December's fee on 1–3 January).
 */
export const LATE_PAY_DAYS = 3;

/**
 * Months a resident may pay for (Phnom Penh time): the current month and, during
 * the first LATE_PAY_DAYS days of the month, also the previous month.
 * The current month comes first (the default). Values are YYYY-MM.
 * Computed on the server and checked again on submit.
 */
export function payableMonths(now = new Date()): { value: string; label: string }[] {
  const ymd = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Phnom_Penh" }).format(now);
  const [y, m, day] = ymd.split("-").map(Number);
  const offsets = day <= LATE_PAY_DAYS ? [0, -1] : [0];
  return offsets.map((ahead) => {
    const d = new Date(Date.UTC(y, m - 1 + ahead, 1));
    const yy = d.getUTCFullYear();
    const mm = d.getUTCMonth() + 1;
    const name = `${MONTH_NAMES[mm - 1]} ${yy}`;
    return { value: `${yy}-${String(mm).padStart(2, "0")}`, label: name };
  });
}

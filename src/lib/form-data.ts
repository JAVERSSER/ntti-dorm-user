import "server-only";
import { db } from "./supabase";
import { env } from "./env";
import { DEFAULT_CLOSED_MESSAGE, GRADES, monthChoices, nextOpening, parseDefault, parsePeriods, payableMonths, type MonthChoice, type PayableMonth } from "./options";

export type FormOptions = {
  rooms: string[];
  institutions: string[];
  grades: string[];
  /** Resident roster from admin (Residents page), so students pick their name. */
  residents: { room: string; name: string; grade: string; institution: string }[];
  /** Monthly fee in USD from admin Settings; null until an admin sets it. */
  monthlyFee: number | null;
  /** Months the resident can pay for today (Settings → Payment schedule). Empty = none open. */
  months: PayableMonth[];
  /** This month and next month, for the month picker. */
  choices: MonthChoice[];
  /** Who to contact when payments are closed or a month's time has ended (Settings → Payment schedule). */
  closedMessage: string;
  /** When no month is open: the next scheduled opening, if any. */
  nextOpen: { label: string; opens: string; note: string | null } | null;
};

export type PaymentSchedule = {
  months: PayableMonth[];
  choices: MonthChoice[];
  closedMessage: string;
  nextOpen: { label: string; opens: string; note: string | null } | null;
};


/** Today in Phnom Penh as YYYY-MM-DD. */
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Phnom_Penh" }).format(now);
}

/** "Today" for the payment schedule: Phnom Penh date, or PAYMENT_TEST_TODAY in development. */
export function scheduleToday(): string {
  return env.paymentTestToday ?? todayLocal();
}

/**
 * What residents can pay for today, from admin Settings:
 * - months: the months open today (Payment schedule; other months use the default schedule)
 * Columns that do not exist yet (migration not run) count as "not set".
 */
export async function getPaymentSchedule(): Promise<PaymentSchedule> {
  const { data, error } = await db().from("app_settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw error;
  const today = scheduleToday();
  const periods = parsePeriods(data?.payment_periods);
  const def = parseDefault(data?.payment_default);
  const months = payableMonths(today, periods, def);
  const next = months.length ? null : nextOpening(today, periods, def);


  const closedMessage = (typeof data?.payment_closed_message === "string" && data.payment_closed_message.trim()) || DEFAULT_CLOSED_MESSAGE;
  // Settings → Payment QR turned off: no month can be paid, so no new QR is made
  // (the form and startPayment show "Payments are closed"). Missing column = on.
  if (data?.payment_qr_enabled === false) return { months: [], choices: [], closedMessage, nextOpen: null };
  return { months, choices: monthChoices(today, periods, def), closedMessage, nextOpen: next && { label: next.label, opens: next.opens, note: next.note } };
}


/** Monthly fee (USD) set in admin Settings, or null when not set yet. */
export async function getMonthlyFee(): Promise<number | null> {
  const { data, error } = await db().from("app_settings").select("monthly_fee_usd").eq("id", 1).maybeSingle();
  if (error) throw error;
  const fee = Number(data?.monthly_fee_usd);
  return Number.isFinite(fee) && fee > 0 ? fee : null;
}

/** Active grades in admin order (Grades page). Falls back to the built-in list. */
export async function getGrades(): Promise<string[]> {
  const { data, error } = await db().from("grades").select("name").eq("is_active", true).order("sort_order").order("name");
  if (error) {
    console.error("[options] grades", error.message);
    return [...GRADES];
  }
  return data.map((g) => g.name as string);
}

export async function getFormOptions(): Promise<FormOptions> {
  const supabase = db();
  const [rooms, institutions, monthlyFee, residents, grades, schedule] = await Promise.all([
    supabase.from("rooms").select("name").eq("is_active", true).order("name"),
    supabase.from("institutions").select("code, name").eq("is_active", true).order("code"),
    getMonthlyFee(),
    supabase.from("dorm_residents").select("room, full_name, grade, institution").eq("is_active", true).order("full_name").limit(5000),
    getGrades(),
    getPaymentSchedule(),
  ]);
  // The roster is optional: if it is missing, the form falls back to typing a name.
  if (residents.error) console.error("[options] residents", residents.error.message);

  // Admins may store a school as its code (ITI) or full name; the form shows the short code.
  const schoolCode = new Map<string, string>();
  for (const i of institutions.data ?? []) {
    schoolCode.set(String(i.code).toLowerCase(), i.code as string);
    schoolCode.set(String(i.name).toLowerCase(), i.code as string);
  }
  if (rooms.error) throw rooms.error;
  if (institutions.error) throw institutions.error;

  return {
    rooms: rooms.data.map((r) => r.name as string),
    institutions: institutions.data.map((i) => i.code as string),
    grades,
    residents: (residents.data ?? []).map((r) => ({
      room: r.room as string,
      name: r.full_name as string,
      grade: (r.grade as string | null) ?? "",
      institution: schoolCode.get(String(r.institution ?? "").toLowerCase()) ?? "",
    })),
    monthlyFee,
    months: schedule.months,
    choices: schedule.choices,
    closedMessage: schedule.closedMessage,
    nextOpen: schedule.nextOpen,
  };
}

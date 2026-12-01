import "server-only";
import { db } from "./supabase";
import { env } from "./env";
import { payableMonths } from "./options";
import { GRADES } from "./options";

export type FormOptions = {
  rooms: string[];
  institutions: string[];
  grades: string[];
  /** Resident roster from admin (Residents page), so students pick their name. */
  residents: { room: string; name: string; grade: string; institution: string }[];
  /** Monthly fee in USD from admin Settings; null until an admin sets it. */
  monthlyFee: number | null;
  /** Months the resident can pay for (the current month only). */
  months: { value: string; label: string }[];
  /** Set when an admin closed payments for today (Settings → Payment closed days). */
  closed: PaymentClosure | null;
};

export type PaymentClosure = { date: string; note: string | null };

/** Today in Phnom Penh as YYYY-MM-DD. */
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Phnom_Penh" }).format(now);
}

/**
 * Whether payments are closed today (an admin picked today as a closed day), or null when open.
 * Before the closed-days migration is run the columns are missing: treated as open.
 */
export async function getPaymentClosure(): Promise<PaymentClosure | null> {
  const { data, error } = await db().from("app_settings").select("payment_closed_dates, payment_closed_note").eq("id", 1).maybeSingle();
  if (error) {
    if (error.code === "42703") return null; // column does not exist yet
    throw error;
  }
  const today = env.paymentTestToday ?? todayLocal();
  const dates = (data?.payment_closed_dates as string[] | null) ?? [];
  if (!dates.some((d) => String(d).slice(0, 10) === today)) return null;
  const note = (data?.payment_closed_note as string | null)?.trim();
  return { date: today, note: note || null };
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
  const [rooms, institutions, monthlyFee, residents, grades, closed] = await Promise.all([
    supabase.from("rooms").select("name").eq("is_active", true).order("name"),
    supabase.from("institutions").select("code, name").eq("is_active", true).order("code"),
    getMonthlyFee(),
    supabase.from("dorm_residents").select("room, full_name, grade, institution").eq("is_active", true).order("full_name").limit(5000),
    getGrades(),
    getPaymentClosure(),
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
    months: payableMonths(),
    closed,
  };
}

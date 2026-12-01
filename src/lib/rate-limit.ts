import "server-only";
import { headers } from "next/headers";
import { db } from "./supabase";

/**
 * Limits on making payment QRs, so nobody can flood the database or use up the
 * PayWay API quota.
 *
 *  1. burst(): a quick in-memory limit per server instance (first line, costs nothing).
 *  2. qrQuota(): limits counted in the database (payway_transactions.client_ip),
 *     which hold across every server instance.
 */

/** The visitor's IP. On Vercel these headers are set by the platform, not the browser. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0];
  return (ip ?? "").trim().slice(0, 64) || "unknown";
}

const hits = new Map<string, number[]>();

/** True if `key` made fewer than `max` calls in the last `windowMs` (and counts this one). */
export function burst(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) {
    // Forget idle visitors so memory stays small.
    for (const [k, list] of hits) if (!list.some((t) => now - t < windowMs)) hits.delete(k);
  }
  return true;
}

/**
 * New QRs allowed per IP address in 10 minutes. The whole dormitory may share one
 * Wi-Fi (one public IP), so this must fit every resident paying on the same day.
 */
const PER_IP_10_MIN = 300;
/** New QRs allowed per student and month in one hour. */
const PER_STUDENT_HOUR = 6;
/** New QRs allowed for the whole site in one minute (protects the PayWay quota; ~200 residents at once). */
const SITE_PER_MINUTE = 200;

async function countSince(minutes: number, filter: (q: ReturnType<typeof base>) => ReturnType<typeof base>) {
  const { count, error } = await filter(base().gte("created_at", new Date(Date.now() - minutes * 60_000).toISOString()));
  if (error) throw error;
  return count ?? 0;
}
function base() {
  return db().from("payway_transactions").select("tran_id", { count: "exact", head: true });
}

export type Quota = { ok: true } | { ok: false; message: string };

/**
 * May this visitor create one more QR for this student and month?
 * `roomPattern` is the room as an exact (escaped) ILIKE pattern; `nameMatches` checks a stored name.
 */
export async function qrQuota(ip: string, who: { forMonth: string; roomPattern: string; nameMatches: (name: string) => boolean }): Promise<Quota> {
  const busy: Quota = { ok: false, message: "Too many payment QRs were made. Please wait a few minutes and try again." };

  const [site, fromIp] = await Promise.all([
    countSince(1, (q) => q),
    ip === "unknown" ? Promise.resolve(0) : countSince(10, (q) => q.eq("client_ip", ip)),
  ]);
  if (site >= SITE_PER_MINUTE) return { ok: false, message: "Many people are paying right now. Please try again in a minute." };
  if (fromIp >= PER_IP_10_MIN) return busy;

  const since = new Date(Date.now() - 60 * 60_000).toISOString();
  const { data, error } = await db()
    .from("payway_transactions")
    .select("student_name")
    .eq("for_month", who.forMonth)
    .ilike("room", who.roomPattern)
    .gte("created_at", since)
    .limit(200);
  if (error) throw error;
  if (data.filter((r) => who.nameMatches(r.student_name as string)).length >= PER_STUDENT_HOUR) return busy;

  return { ok: true };
}

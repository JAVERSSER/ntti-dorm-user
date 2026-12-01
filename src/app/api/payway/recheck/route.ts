import { timingSafeEqual } from "node:crypto";
import { syncPayment } from "@/lib/payments";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Most QRs one call may check, and how many are asked of PayWay at the same time. */
const MAX_IDS = 100;
const BATCH = 5;

export type RecheckResult = { tranId: string; state: "paid" | "review" | "pending" | "expired" | "failed" | "unknown" | "error" };

/**
 * Called by the admin app ("Check with ABA" on the Unconfirmed QRs page), never by browsers.
 * Asks PayWay about each QR and records any that were paid, exactly like the page,
 * the callback and the daily job do (syncPayment), so a payment is never recorded twice.
 * Call with header  Authorization: Bearer <ADMIN_RECHECK_SECRET>  and body  { "tranIds": [...] }.
 */
export async function POST(request: Request) {
  const secret = process.env.ADMIN_RECHECK_SECRET?.trim();
  if (!secret) return Response.json({ error: "ADMIN_RECHECK_SECRET is not configured" }, { status: 500 });
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let tranIds: string[];
  try {
    const body = (await request.json()) as { tranIds?: unknown };
    tranIds = Array.isArray(body.tranIds) ? body.tranIds.filter((v): v is string => typeof v === "string" && /^[A-Z0-9]{1,20}$/.test(v)) : [];
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  tranIds = [...new Set(tranIds)].slice(0, MAX_IDS);

  // A few at a time; stop before the function's time limit (the rest come back as "error" and can be checked again).
  const deadline = Date.now() + 50_000;
  const results: RecheckResult[] = [];
  for (let i = 0; i < tranIds.length; i += BATCH) {
    const batch = tranIds.slice(i, i + BATCH);
    if (Date.now() > deadline) {
      results.push(...batch.map((tranId) => ({ tranId, state: "error" as const })));
      continue;
    }
    const settled = await Promise.allSettled(batch.map((id) => syncPayment(id, { recheckFailed: true })));
    settled.forEach((r, j) => {
      const tranId = batch[j];
      if (r.status === "rejected") {
        console.error("[recheck]", tranId, (r.reason as Error).message);
        results.push({ tranId, state: "error" });
        return;
      }
      const v = r.value;
      // A "failed" result with a title means PayWay received money but the amount differs: saved for review.
      const state: RecheckResult["state"] = !v ? "unknown" : v.state === "failed" && v.title ? "review" : v.state;
      results.push({ tranId, state });
    });
  }
  return Response.json({ ok: true, results });
}

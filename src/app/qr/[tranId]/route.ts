import { downloadName } from "@/lib/file-name";
import { khqrCard } from "@/lib/khqr-card";
import { db } from "@/lib/supabase";

/**
 * The one-time KHQR for a transaction, in the KHQR card style (see khqrCard),
 * as a PNG file download (Content-Disposition: attachment). Telegram's Android
 * in-app browser cannot save blob: downloads made in the page, but it does
 * download a real URL marked as an attachment. Transaction ids are random, and
 * the QR only lets someone pay.
 */
export async function GET(request: Request, { params }: { params: Promise<{ tranId: string }> }) {
  const { tranId } = await params;
  if (!/^[A-Z0-9]{1,20}$/.test(tranId)) return new Response("Not found", { status: 404 });

  const { data, error } = await db().from("payway_transactions").select("qr_string, amount, currency").eq("tran_id", tranId).maybeSingle();
  if (error) {
    console.error("[qr]", error.message);
    return new Response("Server error", { status: 500 });
  }
  const text = (data?.qr_string as string | undefined) ?? "";
  if (!text) return new Response("QR not found", { status: 404 });

  return khqrCard({
    text,
    amount: Number(data?.amount ?? 0),
    currency: String(data?.currency ?? "USD"),
    headers: {
      "Content-Disposition": `attachment; filename="${downloadName(new URL(request.url).searchParams.get("name"), "dormpay-qr")}.png"`,
      "Cache-Control": "private, max-age=3600, immutable",
    },
  });
}

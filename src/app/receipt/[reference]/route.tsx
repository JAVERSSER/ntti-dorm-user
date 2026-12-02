import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { downloadName } from "@/lib/file-name";
import { loadKhmerFonts } from "@/lib/fonts";
import { imageText } from "@/lib/khmer-text";
import { verifyReceipt } from "@/lib/receipt";
import { db } from "@/lib/supabase";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function formatMonth(forMonth: string) {
  const [y, m] = forMonth.split("-").map(Number);
  return `${MONTH_NAMES[m - 1] ?? ""} ${y}`;
}

const SLATE_50 = "#f8fafc";
const SLATE_200 = "#e2e8f0";
const SLATE_500 = "#64748b";
const SLATE_900 = "#0f172a";

function formatAmount(amount: number, currency: string) {
  return currency.toUpperCase() === "USD"
    ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount)
    : `${amount.toLocaleString("en-US")} ${currency}`;
}

/** The DormPay logo as a data URL (read once; the receipt still renders without it). */
let logoUrl: Promise<string | null> | null = null;
function loadLogo() {
  logoUrl ??= readFile(path.join(process.cwd(), "public/logo.png")).then(
    (png) => `data:image/png;base64,${png.toString("base64")}`,
    () => null,
  );
  return logoUrl;
}

function formatTime(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Phnom_Penh",
  }).format(new Date(iso));
}

function formatDay(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Phnom_Penh" }).format(new Date(iso));
}

/**
 * The payment receipt as a PNG. Opening the link shows it (Content-Disposition: inline);
 * with ?download=1 it is a file download, so phones save it instead of opening it.
 */
export async function GET(request: Request, { params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const query = new URL(request.url).searchParams;
  const sig = query.get("sig");
  if (!verifyReceipt(reference, sig)) return new Response("Not found", { status: 404 });

  const { data, error } = await db()
    .from("payment_submissions")
    // "*": is_cash / is_late exist only after the late and cash payment migrations.
    .select("*")
    .eq("reference", reference)
    .maybeSingle();
  if (error) {
    console.error("[receipt]", error.message);
    return new Response("Server error", { status: 500 });
  }
  if (!data) return new Response("Not found", { status: 404 });

  // PayWay payments are confirmed on the spot; older screenshot payments wait for the office.
  const confirmed = data.status === "approved";
  const amount = data.amount != null ? formatAmount(Number(data.amount), (data.currency as string | null) ?? "USD") : null;
  const month = formatMonth(String(data.for_month));
  // Added by the office by hand: cash, bank transfer, or other (manual_method; older rows only is_cash).
  const manual = (data.manual_method as string | null | undefined) ?? (data.is_cash === true ? "cash" : null);
  const isCash = manual === "cash";
  const isLate = data.is_late === true;
  const method = manual === "cash" ? "Cash" : manual === "bank" ? "Bank transfer" : manual === "other" ? "Other" : data.payway_tran_id ? "ABA KHQR" : "Bank transfer";
  const rows: [string, string][] = [
    ["Student", data.student_name as string],
    ["Room", data.room as string],
    ["Month", month],
    // Cash is recorded by the day it was received, so no time of day.
    [data.paid_at ? "Date" : "Submitted", manual ? formatDay(data.paid_at as string) : formatTime((data.paid_at ?? data.created_at) as string)],
    ["Paid by", isLate ? `${method} · late` : method],
    // Cash: the office's receipt number (C-2026-0001), given by the database.
    ...(typeof data.receipt_no === "string" && data.receipt_no ? [["Receipt no.", data.receipt_no] as [string, string]] : []),
    ["Reference", data.reference as string],
  ];
  const tone = confirmed
    ? { solid: "#10b981", soft: "#d1fae5", tint: "#ecfdf5", text: "#065f46" }
    : { solid: "#f59e0b", soft: "#fef3c7", tint: "#fffbeb", text: "#92400e" };

  const [fonts, logo, values] = await Promise.all([
    loadKhmerFonts(),
    loadLogo(),
    // Khmer names and rooms are shaped with HarfBuzz (next/og misplaces Khmer subscripts and vowels).
    Promise.all(rows.map(([, value]) => imageText(value, { size: 32, color: SLATE_900 }))),
  ]);
  return new ImageResponse(
    (
      // Same look as the "Payment successful" screen: a paper receipt with a torn edge.
      <div style={{ width: "100%", height: "100%", display: "flex", background: SLATE_50, padding: 56, fontFamily: "sans-serif" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            flex: 1,
            background: "white",
            backgroundImage: `linear-gradient(to bottom, ${tone.tint}, white 420px)`,
            borderRadius: 40,
            border: `2px solid ${SLATE_200}`,
            padding: "56px 64px",
            overflow: "hidden",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- inside a generated image, not the page */}
          {logo && <img src={logo} width={140} height={140} style={{ borderRadius: 70, flexShrink: 0 }} alt="" />}

          {/* Tick (clock while the office still has to check it) in a soft ring */}
          <div style={{ marginTop: 28, flexShrink: 0, width: 196, height: 196, borderRadius: 98, background: tone.soft, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 150, height: 150, borderRadius: 75, background: tone.solid, display: "flex", alignItems: "center", justifyContent: "center" }}>
              {confirmed ? (
                <svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              ) : (
                <svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
              )}
            </div>
          </div>

          <div style={{ display: "flex", flexShrink: 0, marginTop: 36, fontSize: 50, lineHeight: 1.25, fontWeight: 700, color: SLATE_900 }}>
            {confirmed ? "Payment successful" : "Payment submitted"}
          </div>

          {/* Status pill */}
          <div
            style={{ marginTop: 20, flexShrink: 0, display: "flex", alignItems: "center", gap: 12, padding: "8px 24px", borderRadius: 999, background: tone.soft, color: tone.text, fontSize: 26, lineHeight: 1.3, fontWeight: 700 }}
          >
            <div style={{ width: 12, height: 12, borderRadius: 6, background: tone.solid }} />
            {confirmed ? (isLate ? "Paid late" : "Paid") : "Waiting for the office"}
          </div>

          {amount && <div style={{ display: "flex", flexShrink: 0, marginTop: 36, fontSize: 104, lineHeight: 1.15, fontWeight: 700, letterSpacing: -2, color: SLATE_900 }}>{amount}</div>}
          <div style={{ display: "flex", flexShrink: 0, marginTop: amount ? 4 : 36, fontSize: 30, lineHeight: 1.3, color: SLATE_500 }}>Dormitory fee</div>

          {/* Torn-receipt edge: half circles cut into both sides, dashes between */}
          <div style={{ display: "flex", flexShrink: 0, alignItems: "center", width: 1080 - 112 - 4, marginTop: 40 }}>
            <div style={{ width: 52, height: 52, borderRadius: 26, background: SLATE_50, border: `2px solid ${SLATE_200}`, marginLeft: -26 }} />
            <div style={{ display: "flex", flex: 1, justifyContent: "space-between", padding: "0 16px" }}>
              {Array.from({ length: 30 }, (_, i) => (
                <div key={i} style={{ width: 16, height: 4, borderRadius: 2, background: SLATE_200 }} />
              ))}
            </div>
            <div style={{ width: 52, height: 52, borderRadius: 26, background: SLATE_50, border: `2px solid ${SLATE_200}`, marginRight: -26 }} />
          </div>

          <div style={{ display: "flex", flexShrink: 0, flexDirection: "column", width: "100%", marginTop: 16 }}>
            {rows.map(([label], i) => (
              <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "18px 0", lineHeight: 1.3, borderTop: i ? "2px solid #f1f5f9" : "none", fontSize: 32 }}>
                <div style={{ color: SLATE_500 }}>{label}</div>
                <div style={{ color: SLATE_900, fontWeight: 700, maxWidth: 600, textAlign: "right", letterSpacing: label === "Reference" || label === "Receipt no." ? 4 : 0, display: "flex" }}>{values[i]}</div>
              </div>
            ))}
          </div>

          <div style={{ marginTop: "auto", fontSize: 24, color: "#94a3b8", display: "flex" }}>
            {!confirmed
              ? "The dormitory office will check your payment."
              : manual
                ? isCash
                  ? "Paid in cash · received by the dormitory office"
                  : "Payment recorded by the dormitory office"
                : data.payway_tran_id
                  ? "Paid with ABA KHQR · confirmed by ABA PayWay"
                  : "Approved by the dormitory office"}
          </div>
        </div>
      </div>
    ),
    {
      width: 1080,
      // 6 rows fit 1660 px; each extra row (receipt no.) needs about 74 px more.
      height: 1660 + Math.max(0, rows.length - 6) * 74,
      fonts,
      headers: {
        // Shown in the browser by default, so a pasted or shared link previews on laptops and phones;
        // ?download=1 (the download buttons) saves it as a file instead.
        "Content-Disposition": `${query.get("download") === "1" ? "attachment" : "inline"}; filename="${downloadName(query.get("name"), `dormpay-receipt-${reference}`)}.png"`,
        "Cache-Control": "private, no-store",
      },
    },
  );
}

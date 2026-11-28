import "server-only";
import { ImageResponse } from "next/og";
import QRCode from "qrcode";
import { loadKhmerFonts } from "./fonts";

const KHQR_RED = "#E1232E";

/** Card size in pixels (3:4, like the KHQR card). The page shows it smaller. */
const W = 600;
const H = 800;
const QR_SIZE = 440;

/**
 * The merchant name inside a KHQR text (EMV tag 59), e.g. "BobDevTeam".
 * The text is a row of tags: 2-digit id, 2-digit length, value.
 */
function merchantName(qr: string) {
  let name: string | null = null;
  let i = 0;
  while (i < qr.length) {
    const head = qr.slice(i, i + 4);
    if (!/^\d{4}$/.test(head) || i + 4 + Number(head.slice(2)) > qr.length) return null; // not a well-formed KHQR
    const value = qr.slice(i + 4, i + 4 + Number(head.slice(2)));
    if (head.startsWith("59")) name = value;
    i += 4 + value.length;
  }
  return name?.trim() || null;
}

function formatAmount(amount: number, currency: string) {
  return currency === "KHR"
    ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(amount)
    : new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
}

/**
 * A KHQR as a PNG in the KHQR card style: red KHQR header, merchant name,
 * amount, then the QR with the currency badge in the middle. Drawn from the
 * KHQR text, so the picture holds nothing else.
 */
export async function khqrCard({ text, amount, currency, headers }: { text: string; amount: number; currency: string; headers?: Record<string, string> }) {
  const name = merchantName(text) ?? "DormPay";
  // "Q" error correction so the currency badge in the middle never stops it scanning.
  const svg = await QRCode.toString(text, { type: "svg", margin: 0, errorCorrectionLevel: "Q", width: QR_SIZE });
  const qrSrc = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", flexDirection: "column", background: "white", borderRadius: 36, overflow: "hidden", position: "relative", fontFamily: "sans-serif" }}>
        <div style={{ height: 96, background: KHQR_RED, display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 46, fontWeight: 700, letterSpacing: 8 }}>
          KHQR
        </div>
        {/* The folded corner under the header, as on the KHQR card. */}
        <svg width="64" height="40" viewBox="0 0 64 40" style={{ position: "absolute", top: 96, right: 0 }}>
          <polygon points="0,0 64,0 64,40" fill={KHQR_RED} />
        </svg>

        <div style={{ display: "flex", flexDirection: "column", padding: "30px 48px 0" }}>
          <div style={{ fontSize: 30, color: "#374151", fontFamily: "sans-serif, Noto Sans Khmer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>
          <div style={{ display: "flex", alignItems: "flex-end", marginTop: 4 }}>
            <div style={{ fontSize: 60, lineHeight: 1, color: "#111827" }}>{formatAmount(amount, currency)}</div>
            <div style={{ fontSize: 26, color: "#111827", marginLeft: 8, marginBottom: 6 }}>{currency}</div>
          </div>
        </div>

        <svg width={W} height="4" viewBox={`0 0 ${W} 4`} style={{ marginTop: 28 }}>
          <line x1="0" y1="2" x2={W} y2="2" stroke="#d1d5db" strokeWidth="3" strokeDasharray="12 10" />
        </svg>

        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: QR_SIZE, height: QR_SIZE, display: "flex", position: "relative", alignItems: "center", justifyContent: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a PNG, not a page */}
            <img src={qrSrc} width={QR_SIZE} height={QR_SIZE} style={{ position: "absolute", top: 0, left: 0 }} />
            <div style={{ width: 72, height: 72, borderRadius: 36, background: KHQR_RED, border: "6px solid white", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 38, fontWeight: 700, fontFamily: "sans-serif, Noto Sans Khmer" }}>
              {currency === "KHR" ? "៛" : "$"}
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: await loadKhmerFonts(),
      headers,
    },
  );
}

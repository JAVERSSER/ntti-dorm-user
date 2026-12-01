import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import QRCode from "qrcode";
import { loadCardFonts } from "./fonts";
import { imageText } from "./khmer-text";

const KHQR_RED = "#E1232E";

/**
 * Sizes below are in card units (a 600 × 800 card, 3:4 like the KHQR card).
 * The PNG is drawn S times bigger so it stays sharp on phone screens (2–3×
 * pixel density), mainly the small detailed logo.
 */
const S = 2;
const px = (n: number) => n * S;
const W = 600;
const H = 800;
const QR_SIZE = 440;
/** The NTTI logo in the middle of the QR (inside a white ring). Keep it under ~110 or the QR may not scan. */
const LOGO_SIZE = 100;
const RING = 8;

/** public/logo.png (the round NTTI logo) as a data URL. Loaded once. */
let logo: Promise<string> | null = null;
function loadLogo() {
  logo ??= readFile(path.join(process.cwd(), "public", "logo.png")).then((data) => `data:image/png;base64,${data.toString("base64")}`);
  return logo;
}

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
 * amount, then the QR with the NTTI logo in the middle. Drawn from the
 * KHQR text, so the picture holds nothing else.
 */
export async function khqrCard({ text, amount, currency, headers }: { text: string; amount: number; currency: string; headers?: Record<string, string> }) {
  const name = merchantName(text) ?? "DormPay";
  // "Q" error correction so the logo in the middle never stops it scanning.
  const svg = await QRCode.toString(text, { type: "svg", margin: 0, errorCorrectionLevel: "Q", width: px(QR_SIZE) });
  const qrSrc = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  const [logoSrc, nameText] = await Promise.all([
    loadLogo(),
    // A Khmer merchant name is shaped with HarfBuzz (next/og misplaces Khmer subscripts and vowels).
    imageText(name, { size: px(30), color: "#374151", align: "start" }),
  ]);

  return new ImageResponse(
    (
      <div style={{ width: px(W), height: px(H), display: "flex", flexDirection: "column", background: "white", borderRadius: px(36), overflow: "hidden", position: "relative", fontFamily: "Nunito Sans, Noto Sans Khmer" }}>
        <div style={{ height: px(96), background: KHQR_RED, display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: px(46), fontWeight: 400, letterSpacing: px(8), fontFamily: "Noto Sans" }}>
          KHQR
        </div>
        {/* The folded corner under the header, as on the KHQR card. */}
        <svg width={px(64)} height={px(40)} viewBox="0 0 64 40" style={{ position: "absolute", top: px(96), right: 0 }}>
          <polygon points="0,0 64,0 64,40" fill={KHQR_RED} />
        </svg>

        <div style={{ display: "flex", flexDirection: "column", padding: `${px(30)}px ${px(48)}px 0` }}>
          <div style={{ fontSize: px(30), fontWeight: 400, fontFamily: "Noto Sans, Noto Sans Khmer", color: "#374151", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex" }}>{nameText}</div>
          <div style={{ display: "flex", alignItems: "flex-end", marginTop: px(4) }}>
            <div style={{ fontSize: px(60), fontWeight: 400, fontFamily: "Noto Sans", lineHeight: 1, color: "#111827" }}>{formatAmount(amount, currency)}</div>
            <div style={{ fontSize: px(26), fontWeight: 400, fontFamily: "Noto Sans", color: "#111827", marginLeft: px(8), marginBottom: px(6) }}>{currency}</div>
          </div>
        </div>

        <svg width={px(W)} height={px(4)} viewBox={`0 0 ${W} 4`} style={{ marginTop: px(28) }}>
          <line x1="0" y1="2" x2={W} y2="2" stroke="#d1d5db" strokeWidth="3" strokeDasharray="12 10" />
        </svg>

        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: px(QR_SIZE), height: px(QR_SIZE), display: "flex", position: "relative", alignItems: "center", justifyContent: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a PNG, not a page */}
            <img src={qrSrc} width={px(QR_SIZE)} height={px(QR_SIZE)} style={{ position: "absolute", top: 0, left: 0 }} />
            <div style={{ width: px(LOGO_SIZE + 2 * RING), height: px(LOGO_SIZE + 2 * RING), borderRadius: px(LOGO_SIZE / 2 + RING), background: "white", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a PNG, not a page */}
              <img src={logoSrc} width={px(LOGO_SIZE)} height={px(LOGO_SIZE)} style={{ borderRadius: px(LOGO_SIZE / 2) }} />
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: px(W),
      height: px(H),
      fonts: await loadCardFonts(),
      headers,
    },
  );
}

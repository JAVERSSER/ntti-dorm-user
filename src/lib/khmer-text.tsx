import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ReactNode } from "react";

/**
 * Khmer text for generated images (next/og). Its text engine does not shape
 * Khmer: subscript consonants (ជើង) and vowel signs land in the wrong place.
 * So Khmer runs are shaped here with HarfBuzz (the engine browsers use) and
 * drawn as an SVG of the glyph outlines; other text stays normal text.
 */

type Hb = typeof import("harfbuzzjs");
type Shaper = { hb: Hb; font: InstanceType<Hb["Font"]>; upem: number; ascender: number; descender: number };

const KHMER = /[ក-៿᧠-᧿]/;
/** A Khmer run, with the spaces around and inside it (the Khmer font has a space glyph). */
const KHMER_RUN = /\s*[ក-៿᧠-᧿](?:[ក-៿᧠-᧿​-‍\s]*[ក-៿᧠-᧿​-‍])?\s*/g;

const shapers = new Map<400 | 700, Promise<Shaper>>();
function shaper(weight: 400 | 700): Promise<Shaper> {
  let s = shapers.get(weight);
  if (!s) {
    s = (async () => {
      const hb = await import("harfbuzzjs");
      const data = await readFile(path.join(process.cwd(), "src/assets/fonts", `NotoSansKhmer-${weight === 700 ? "Bold" : "Regular"}.ttf`));
      const face = new hb.Face(new hb.Blob(data));
      const font = new hb.Font(face);
      const { ascender, descender } = font.hExtents();
      return { hb, font, upem: face.upem, ascender, descender };
    })();
    s.catch(() => shapers.delete(weight)); // try again next time
    shapers.set(weight, s);
  }
  return s;
}

function escapeAttr(v: string) {
  return v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** One Khmer run as an SVG image of its shaped glyphs, `size` px tall text. */
async function khmerImage(text: string, size: number, weight: 400 | 700, color: string): Promise<{ src: string; width: number; height: number }> {
  const { hb, font, upem, ascender, descender } = await shaper(weight);
  const buffer = new hb.Buffer(); // freed by harfbuzzjs when garbage collected
  buffer.addText(text);
  buffer.guessSegmentProperties();
  hb.shape(font, buffer);
  const infos = buffer.getGlyphInfos();
  const positions = buffer.getGlyphPositions();
  const scale = size / upem;
  let x = 0;
  const paths: string[] = [];
  infos.forEach((glyph, i) => {
    const p = positions[i];
    const d = font.glyphToPath(glyph.codepoint);
    if (d) {
      const gx = (x + p.xOffset) * scale;
      const gy = (ascender - p.yOffset) * scale;
      paths.push(`<path transform="translate(${gx.toFixed(2)} ${gy.toFixed(2)}) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${d}"/>`);
    }
    x += p.xAdvance;
  });
  const width = Math.max(1, Math.ceil(x * scale));
  const height = Math.ceil((ascender - descender) * scale);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><g fill="${escapeAttr(color)}">${paths.join("")}</g></svg>`;
  return { src: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, width, height };
}

/**
 * `text` ready for an ImageResponse: as is when it has no Khmer, otherwise a
 * row of shaped Khmer images and plain text pieces. Use the same font size
 * and weight as the surrounding style; `align` places the pieces when they wrap.
 */
export async function imageText(
  text: string,
  { size, weight = 400, color, align = "end" }: { size: number; weight?: 400 | 700; color: string; align?: "start" | "center" | "end" },
): Promise<ReactNode> {
  if (!KHMER.test(text)) return text;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(KHMER_RUN)) {
    if (m.index > last) parts.push(<span key={last}>{text.slice(last, m.index)}</span>);
    const img = await khmerImage(m[0], size, weight, color);
    // eslint-disable-next-line @next/next/no-img-element -- inside a generated image, not the page
    parts.push(<img key={m.index} src={img.src} width={img.width} height={img.height} alt="" />);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(<span key={last}>{text.slice(last)}</span>);
  return <span style={{ display: "flex", alignItems: "center", flexWrap: "wrap", justifyContent: align === "center" ? "center" : `flex-${align}` }}>{parts}</span>;
}

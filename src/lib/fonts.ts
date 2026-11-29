import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

type Font = { name: string; data: Buffer; weight: 400 | 700; style: "normal" };

/** Khmer text in generated images needs a Khmer font; Latin text keeps the built-in font. Loaded once. */
let khmerFonts: Promise<Font[]> | null = null;
export function loadKhmerFonts() {
  khmerFonts ??= Promise.all(
    ([["Regular", 400], ["Bold", 700]] as const).map(async ([file, weight]) => ({
      name: "Noto Sans Khmer",
      data: await readFile(path.join(process.cwd(), "src/assets/fonts", `NotoSansKhmer-${file}.ttf`)),
      weight,
      style: "normal" as const,
    })),
  );
  return khmerFonts;
}

/**
 * Fonts for the KHQR card (SIL Open Font License, from Google Fonts): Nunito
 * Sans for Latin text in regular, bold and extra bold, Noto Sans for the
 * "KHQR" header and the currency, plus Khmer for Khmer merchant names and the ៛ sign. Loaded once.
 */
let cardFonts: Promise<{ name: string; data: Buffer; weight: 400 | 700 | 800; style: "normal" }[]> | null = null;
export function loadCardFonts() {
  cardFonts ??= Promise.all([
    ...(([["Regular", 400], ["Bold", 700], ["ExtraBold", 800]] as const).map(async ([file, weight]) => ({
      name: "Nunito Sans",
      data: await readFile(path.join(process.cwd(), "src/assets/fonts", `NunitoSans-${file}.woff`)),
      weight,
      style: "normal" as const,
    }))),
    readFile(path.join(process.cwd(), "src/assets/fonts", "NotoSans-Regular.woff")).then((data) => ({ name: "Noto Sans", data, weight: 400 as const, style: "normal" as const })),
  ]).then(async (latin) => [...latin, ...(await loadKhmerFonts())]);
  return cardFonts;
}

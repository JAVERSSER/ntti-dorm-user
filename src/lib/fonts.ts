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

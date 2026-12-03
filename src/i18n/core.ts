// Language (Khmer / English) and theme (light / dark) shared by server and browser code.
// English text is the key; i18n/km.ts maps it to Khmer. Text without a Khmer entry shows in English.

export type Lang = "en" | "km";
export type Theme = "light" | "dark";
export type Vars = Record<string, string | number>;

export const LANG_COOKIE = "student_lang";
export const THEME_COOKIE = "student_theme";
/** One year. */
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export interface T {
  /** Translate `text`; `{name}` placeholders are filled from `vars`. */
  (text: string, vars?: Vars): string;
  lang: Lang;
  /** An already formatted date ("Nov 2026", "29 Nov 2026, 14:05") in the current language: Khmer month names and digits. */
  date: (text: string) => string;
  /** Digits as Khmer digits (០–៩) in Khmer, unchanged in English. */
  digits: (text: string | number) => string;
}

const KM_MONTHS = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];
const KM_DIGITS = "០១២៣៤៥៦៧៨៩";
const EN_SHORT = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\b/g;

export function makeT(lang: Lang, dict: Record<string, string>): T {
  const fill = (s: string, vars?: Vars) =>
    vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
  const t = ((text: string, vars?: Vars) => fill(lang === "km" ? (dict[text] ?? text) : text, vars)) as T;
  t.lang = lang;
  t.digits = (text) => (lang === "km" ? String(text).replace(/[0-9]/g, (d) => KM_DIGITS[Number(d)]) : String(text));
  t.date = (text) =>
    lang === "km" ? t.digits(text.replace(MONTH_RE, (m) => KM_MONTHS[EN_SHORT.indexOf(m.slice(0, 3).toLowerCase())] ?? m)) : text;
  return t;
}

export function isTheme(v: unknown): v is Theme {
  return v === "light" || v === "dark";
}

/** Browser bar colour (phone status bar, tab strip): the header colour of each theme. */
export const THEME_COLORS: Record<Theme, string> = { light: "#ffffff", dark: "#0f1115" };

/**
 * Runs in <head> before the page is drawn, so there is no flash of the wrong colours.
 * Without a choice the page is light.
 */
export const THEME_SCRIPT = `(function(){var d=document.documentElement;function a(){var k=d.getAttribute("data-theme")==="dark";d.classList.toggle("dark",k);d.style.colorScheme=k?"dark":"light";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",k?"#0f1115":"#ffffff");}a();window.__applyTheme=a;})();`;

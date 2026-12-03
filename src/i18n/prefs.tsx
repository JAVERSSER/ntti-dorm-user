"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { COOKIE_MAX_AGE, LANG_COOKIE, THEME_COOKIE, type Lang, type Theme } from "./core";
import { useSavedTheme, useT } from "./client";

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
}

/** Cambodia flag (simplified temple). */
function KhmerFlag({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 30 20" className={className} aria-hidden>
      <rect width="30" height="20" fill="#032EA1" />
      <rect y="5" width="30" height="10" fill="#E00025" />
      <g fill="#fff">
        <rect x="9" y="12.6" width="12" height="1.2" />
        <rect x="10" y="10.4" width="10" height="2.2" />
        <rect x="13.9" y="6.6" width="2.2" height="3.8" />
        <rect x="10.9" y="8.4" width="1.7" height="2" />
        <rect x="17.4" y="8.4" width="1.7" height="2" />
        <path d="M15 5.4l.7 1.2h-1.4z" />
        <path d="M11.75 7.4l.6 1h-1.2zM18.25 7.4l.6 1h-1.2z" />
      </g>
    </svg>
  );
}

/** United Kingdom flag. */
function EnglishFlag({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 60 30" className={className} aria-hidden>
      <clipPath id={`${id}s`}>
        <path d="M0,0 v30 h60 v-30 z" />
      </clipPath>
      <clipPath id={`${id}t`}>
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <g clipPath={`url(#${id}s)`}>
        <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
        <path d="M0,0 L60,30 M60,0 L0,30" clipPath={`url(#${id}t)`} stroke="#C8102E" strokeWidth="4" />
        <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </g>
    </svg>
  );
}

const LANGS: { value: Lang; label: string; Flag: typeof KhmerFlag }[] = [
  { value: "km", label: "ខ្មែរ", Flag: KhmerFlag },
  { value: "en", label: "EN", Flag: EnglishFlag },
];

/**
 * Khmer / English switch with a sliding thumb. The thumb moves at once;
 * the page is then drawn again on the server in the new language.
 */
export function LanguageToggle() {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [lang, setLang] = useState<Lang>(t.lang);
  const index = LANGS.findIndex((l) => l.value === lang);

  function choose(next: Lang) {
    if (next === lang) return;
    setLang(next);
    setCookie(LANG_COOKIE, next);
    document.documentElement.setAttribute("lang", next);
    startTransition(() => router.refresh());
  }

  return (
    <div
      role="radiogroup"
      aria-label={t("Change language")}
      className={`relative grid h-9 grid-cols-2 rounded-full border border-slate-200 bg-slate-100 p-0.5 transition-opacity ${pending ? "opacity-70" : ""}`}
    >
      <span
        aria-hidden
        className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-surface shadow-sm ring-1 ring-slate-200 transition-transform duration-300 ease-[cubic-bezier(.34,1.4,.64,1)]"
        style={{ transform: `translateX(${index * 100}%)` }}
      />
      {LANGS.map(({ value, label, Flag }) => {
        const active = value === lang;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            title={value === "km" ? "ភាសាខ្មែរ" : "English"}
            onClick={() => choose(value)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-semibold transition-colors duration-200 ${
              active ? "text-slate-900" : "text-slate-500 hover:text-slate-700"
            }`}
          >
            <Flag
              className={`h-3.5 w-5 shrink-0 overflow-hidden rounded-[3px] ring-1 ring-black/10 transition-all duration-300 ${
                active ? "scale-100 opacity-100" : "scale-90 opacity-60 grayscale-[40%]"
              }`}
            />
            <span className="hidden sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

let fadeTimer = 0;

/** One button: tap to switch between light and dark. The sun and moon swap with a turn. */
export function ThemeToggle() {
  const t = useT();
  const [theme, setTheme] = useState<Theme>(useSavedTheme());
  const dark = theme === "dark";

  function toggle() {
    const next: Theme = dark ? "light" : "dark";
    setTheme(next);
    setCookie(THEME_COOKIE, next);
    const html = document.documentElement;
    // Fade the colours for a moment (html.theme-fade in globals.css), then back to normal.
    html.classList.add("theme-fade");
    html.setAttribute("data-theme", next);
    (window as unknown as { __applyTheme?: () => void }).__applyTheme?.();
    window.clearTimeout(fadeTimer);
    fadeTimer = window.setTimeout(() => html.classList.remove("theme-fade"), 300);
  }

  const icon = "absolute h-4 w-4 transition-all duration-500 ease-[cubic-bezier(.34,1.4,.64,1)]";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={t("Theme")}
      aria-pressed={dark}
      title={t(dark ? "Light" : "Dark")}
      className="relative inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-900 active:scale-95"
    >
      <Sun className={`${icon} text-amber-500 ${dark ? "-rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100"}`} aria-hidden />
      <Moon className={`${icon} text-blue-400 ${dark ? "rotate-0 scale-100 opacity-100" : "rotate-90 scale-0 opacity-0"}`} aria-hidden />
    </button>
  );
}

export function PrefsControls() {
  return (
    <div className="flex items-center gap-2">
      <LanguageToggle />
      <ThemeToggle />
    </div>
  );
}

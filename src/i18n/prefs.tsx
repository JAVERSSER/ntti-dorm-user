"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Languages, Monitor, Moon, Sun } from "lucide-react";
import { COOKIE_MAX_AGE, LANG_COOKIE, THEME_COOKIE, type Theme } from "./core";
import { useSavedTheme, useT } from "./client";

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
}

const button =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60";

/** Switches between Khmer and English. The page is drawn again on the server in the new language. */
export function LanguageToggle() {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const next = t.lang === "km" ? "en" : "km";
  return (
    <button
      type="button"
      className={button}
      disabled={pending}
      onClick={() => {
        setCookie(LANG_COOKIE, next);
        document.documentElement.lang = next;
        startTransition(() => router.refresh());
      }}
      aria-label={t("Change language")}
      title={t("Change language")}
    >
      <Languages className="h-4 w-4" aria-hidden />
      <span>{next === "km" ? "ខ្មែរ" : "EN"}</span>
    </button>
  );
}

const THEMES: { value: Theme; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "auto", label: "Auto (follow device)", Icon: Monitor },
];

/** Light / Dark / Auto menu. Auto follows the phone or computer setting, also when it changes later. */
export function ThemeMenu() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(useSavedTheme());
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function choose(next: Theme) {
    setTheme(next);
    setOpen(false);
    setCookie(THEME_COOKIE, next);
    document.documentElement.setAttribute("data-theme", next);
    (window as unknown as { __applyTheme?: () => void }).__applyTheme?.();
  }

  const Current = THEMES.find((x) => x.value === theme)?.Icon ?? Monitor;
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        className={button}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("Theme")}
        title={t("Theme")}
      >
        <Current className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-1 w-52 rounded-lg border border-slate-200 bg-surface p-1 shadow-lg">
          {THEMES.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={theme === value}
              onClick={() => choose(value)}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
            >
              <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
              <span className="flex-1">{t(label)}</span>
              {theme === value && <Check className="h-4 w-4 text-blue-600" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PrefsControls() {
  return (
    <div className="flex items-center">
      <LanguageToggle />
      <ThemeMenu />
    </div>
  );
}

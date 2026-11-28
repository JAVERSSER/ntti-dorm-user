"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { makeT, type Lang, type T, type Theme } from "./core";
import { km } from "./km";

const PrefsContext = createContext<{ lang: Lang; theme: Theme }>({ lang: "en", theme: "light" });

/** Language and saved theme choice, read from cookies by the root layout. */
export function I18nProvider({ lang, theme, children }: { lang: Lang; theme: Theme; children: ReactNode }) {
  const value = useMemo(() => ({ lang, theme }), [lang, theme]);
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

/** Translator for client components. */
export function useT(): T {
  const { lang } = useContext(PrefsContext);
  return useMemo(() => makeT(lang, km), [lang]);
}

/** The theme saved when the page was loaded. */
export function useSavedTheme(): Theme {
  return useContext(PrefsContext).theme;
}

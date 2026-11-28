import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { isTheme, LANG_COOKIE, makeT, THEME_COOKIE, type Lang, type T, type Theme } from "./core";
import { km } from "./km";

/** The visitor's language: their choice (cookie), else English. */
export const getLang = cache(async (): Promise<Lang> => {
  const chosen = (await cookies()).get(LANG_COOKIE)?.value;
  return chosen === "km" ? "km" : "en";
});

/** Light, dark, or auto (follow the device); light until the visitor chooses. */
export async function getTheme(): Promise<Theme> {
  const v = (await cookies()).get(THEME_COOKIE)?.value;
  return isTheme(v) ? v : "light";
}

/** Translator for server components, server actions and route handlers. */
export async function getT(): Promise<T> {
  return makeT(await getLang(), km);
}

import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Kantumruy_Pro } from "next/font/google";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { BackgroundRefresh } from "@/components/background-refresh";
import { THEME_COLORS, THEME_SCRIPT } from "@/i18n/core";
import { LEGACY_POLYFILLS } from "@/lib/legacy-polyfills";
import { I18nProvider } from "@/i18n/client";
import { getLang, getT, getTheme } from "@/i18n/server";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Khmer letters: Geist has none, so the browser falls through to this font for them.
const khmer = Kantumruy_Pro({ variable: "--font-khmer", subsets: ["khmer"], display: "swap" });

// Tab title in the visitor's language (the layout already reads the language and theme cookies).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: { default: t("Dormitory Fee Payment"), template: `%s · ${t("Dormitory")}` },
    description: t("Pay your dormitory fee with ABA KHQR."),
    robots: { index: false, follow: false },
    icons: { icon: "/logo.png" },
  };
}

export async function generateViewport(): Promise<Viewport> {
  return {
    // Browser bar in the same colour as the header, light or dark (the theme toggle updates it too).
    themeColor: THEME_COLORS[await getTheme()],
    width: "device-width",
    initialScale: 1,
    // Lets the pay bar keep clear of the iPhone home bar (env(safe-area-inset-bottom)).
    viewportFit: "cover",
    // Android Chrome: the on-screen keyboard shrinks the page instead of covering it,
    // so the field being typed in and the sheets' search box stay in view.
    interactiveWidget: "resizes-content",
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [lang, theme] = await Promise.all([getLang(), getTheme()]);
  return (
    // The theme script adds class="dark" before the page is drawn, so React must not complain about it.
    <html lang={lang} data-theme={theme} className={`${geistSans.variable} ${geistMono.variable} ${khmer.variable} h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: LEGACY_POLYFILLS }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <I18nProvider lang={lang} theme={theme}>
          <BackgroundRefresh />
          <SiteHeader />
          <main id="main" className="mx-auto w-full max-w-2xl flex-1 px-4 py-4 sm:py-10">
            {children}
          </main>
          <SiteFooter />
        </I18nProvider>
      </body>
    </html>
  );
}

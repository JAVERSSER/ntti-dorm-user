import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Kantumruy_Pro } from "next/font/google";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { BackgroundRefresh } from "@/components/background-refresh";
import { THEME_SCRIPT } from "@/i18n/core";
import { I18nProvider } from "@/i18n/client";
import { getLang, getTheme } from "@/i18n/server";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Khmer letters: Geist has none, so the browser falls through to this font for them.
const khmer = Kantumruy_Pro({ variable: "--font-khmer", subsets: ["khmer"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Dormitory Fee Payment", template: "%s · Dormitory" },
  description: "Pay your dormitory fee with ABA KHQR.",
  robots: { index: false, follow: false },
  icons: { icon: "/logo.png" },
};

export const viewport: Viewport = {
  themeColor: "#1d5ce6",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [lang, theme] = await Promise.all([getLang(), getTheme()]);
  return (
    // The theme script adds class="dark" before the page is drawn, so React must not complain about it.
    <html lang={lang} data-theme={theme} className={`${geistSans.variable} ${geistMono.variable} ${khmer.variable} h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <I18nProvider lang={lang} theme={theme}>
          <BackgroundRefresh />
          <SiteHeader />
          <main id="main" className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 sm:py-10">
            {children}
          </main>
          <SiteFooter />
        </I18nProvider>
      </body>
    </html>
  );
}

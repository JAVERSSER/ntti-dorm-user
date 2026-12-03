import Image from "next/image";
import Link from "next/link";
import { Phone } from "lucide-react";
import { getT } from "@/i18n/server";
import { PrefsControls } from "@/i18n/prefs";

export function SiteHeader() {
  return (
    // Solid, no backdrop blur: blur is very slow on old phones and made the select sheets stutter.
    <header className="border-b border-slate-200 bg-surface">
      <div className="mx-auto flex h-16 max-w-2xl items-center justify-between gap-2 px-4">
        <Link href="/" className="flex items-center gap-2 font-bold text-slate-900">
          <Image src="/logo.png" alt="" unoptimized width={36} height={36} className="rounded-full" priority />
          <span>DormPay</span>
        </Link>
        <PrefsControls />
      </div>
    </header>
  );
}

/** The dormitory office's phone number: shown in the footer, and dialled when tapped. */
const OFFICE_PHONE = { label: "017 370 870", tel: "+85517370870" };

export async function SiteFooter() {
  const t = await getT();
  return (
    <footer className="site-footer mt-auto border-t border-slate-200 bg-surface">
      <div className="mx-auto max-w-2xl px-4 py-6 text-sm text-slate-500">
        <p className="flex flex-wrap items-center gap-x-2">
          <span>{t("Need help? Please contact")}</span>
          <a
            href={`tel:${OFFICE_PHONE.tel}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl font-semibold text-brand-700 dark:text-blue-400 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-brand-100"
          >
            <Phone aria-hidden className="size-4" />
            <span className="tabular-nums">{OFFICE_PHONE.label}</span>
          </a>
        </p>
      </div>
    </footer>
  );
}

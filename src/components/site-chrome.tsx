import Image from "next/image";
import Link from "next/link";
import { getT } from "@/i18n/server";
import { PrefsControls } from "@/i18n/prefs";

export function SiteHeader() {
  return (
    <header className="border-b border-slate-200 bg-surface/90 backdrop-blur">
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

export async function SiteFooter() {
  const t = await getT();
  return (
    <footer className="mt-auto border-t border-slate-200 bg-surface">
      <div className="mx-auto max-w-2xl px-4 py-6 text-sm text-slate-500">
        {t("Need help? Contact the dormitory office.")}
      </div>
    </footer>
  );
}

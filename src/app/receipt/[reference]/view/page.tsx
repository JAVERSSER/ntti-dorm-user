import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Check, Clock, Download } from "lucide-react";
import { buttonClass, Card, cn } from "@/components/ui";
import { getT } from "@/i18n/server";
import { verifyReceipt } from "@/lib/receipt";
import { DATE_ROWS, loadReceipt } from "@/lib/receipt-data";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Payment receipt") };
}

/** Rows whose value is a code, shown in monospace. */
const CODE_ROWS = new Set(["Reference", "Receipt no."]);

/**
 * The page behind the link the office sends a student (Telegram, SMS…). It looks like the
 * "Payment successful" screen the student saw after paying (built as a page, not a picture, so
 * it fits any phone), with a button to save the receipt image. Same signature check as the image.
 */
export default async function ReceiptView({ params, searchParams }: PageProps<"/receipt/[reference]/view">) {
  const [{ reference }, query] = await Promise.all([params, searchParams]);
  const sig = typeof query.sig === "string" ? query.sig : null;
  if (!verifyReceipt(reference, sig)) notFound();

  const [t, receipt] = await Promise.all([getT(), loadReceipt(reference)]);
  if (!receipt) notFound();
  const { confirmed, rejected, isLate, amount, rows, footer } = receipt;
  const download = `/receipt/${encodeURIComponent(reference)}?sig=${encodeURIComponent(sig!)}&download=1`;

  return (
    <Card className="relative mx-auto max-w-sm space-y-2.5 overflow-hidden text-center">
      <div
        className={cn("pointer-events-none absolute inset-x-0 top-0 h-32 bg-linear-to-b to-transparent", confirmed ? "from-emerald-50" : "from-amber-50")}
        aria-hidden
      />

      <div className="relative space-y-2">
        <Image src="/logo.png" alt="" unoptimized width={64} height={64} className="mx-auto hidden size-12 rounded-full bg-white shadow-sm ring-1 ring-slate-200 sm:block" />
        <div className="relative mx-auto size-11 sm:size-14">
          <span className={cn("absolute inset-0 animate-ring rounded-full", confirmed ? "bg-emerald-400/40" : "bg-amber-400/40")} aria-hidden />
          <span
            className={cn(
              "relative flex size-11 animate-pop items-center justify-center rounded-full shadow-lg sm:size-14",
              confirmed ? "bg-emerald-500 shadow-emerald-500/30" : "bg-amber-500 shadow-amber-500/30",
            )}
          >
            {confirmed ? (
              <Check className="size-6 text-white sm:size-7" strokeWidth={3} aria-hidden />
            ) : (
              <Clock className="size-6 text-white sm:size-7" strokeWidth={2.5} aria-hidden />
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <h1 className="text-base font-bold sm:text-lg">{t(confirmed ? "Payment successful" : rejected ? "Payment not accepted" : "Payment submitted")}</h1>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold",
              confirmed ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800",
            )}
          >
            <span className={cn("size-1.5 rounded-full", confirmed ? "bg-emerald-500" : "bg-amber-500")} aria-hidden />
            {t(confirmed ? (isLate ? "Paid late" : "Paid") : rejected ? "Rejected" : "Waiting for the office")}
          </span>
        </div>
      </div>

      <div className="relative">
        {amount && <p className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{amount}</p>}
        <p className="text-xs text-slate-500">{t("Dormitory fee")}</p>
      </div>

      {/* Torn-receipt edge */}
      <div className="relative -mx-5 flex items-center sm:-mx-6" aria-hidden>
        <span className="-ml-3 size-5 rounded-full border border-slate-200 bg-slate-50" />
        <span className="flex-1 border-t-2 border-dashed border-slate-200" />
        <span className="-mr-3 size-5 rounded-full border border-slate-200 bg-slate-50" />
      </div>

      <dl className="divide-y divide-slate-100 text-left text-[13px]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-4 py-1.5">
            <dt className="shrink-0 text-slate-500">{t(label)}</dt>
            <dd className={cn("min-w-0 break-words text-right font-medium text-slate-900", CODE_ROWS.has(label) && "font-mono font-bold tracking-wider")}>
              {label === "Paid via" ? value.split(" · ").map((part) => t(part)).join(" · ") : DATE_ROWS.has(label) ? t.date(value) : value}
            </dd>
          </div>
        ))}
      </dl>

      <p className="text-[11px] leading-tight text-slate-400">{t(footer)}</p>

      <a href={download} className={buttonClass("primary", "min-h-10! w-full text-sm!")}>
        <Download className="size-4" aria-hidden /> {t("Save receipt")}
      </a>
    </Card>
  );
}

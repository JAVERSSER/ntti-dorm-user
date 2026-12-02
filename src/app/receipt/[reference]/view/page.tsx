import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { buttonClass, Card } from "@/components/ui";
import { getT } from "@/i18n/server";
import { verifyReceipt } from "@/lib/receipt";

export const metadata: Metadata = { title: "Payment receipt" };

/**
 * A page that shows a payment receipt, for the link the office sends the student
 * (Telegram, SMS…): the receipt with a download button. Same signature check as the image itself.
 */
export default async function ReceiptView({ params, searchParams }: PageProps<"/receipt/[reference]/view">) {
  const [{ reference }, query] = await Promise.all([params, searchParams]);
  const sig = typeof query.sig === "string" ? query.sig : null;
  if (!verifyReceipt(reference, sig)) notFound();

  const t = await getT();
  const base = `/receipt/${encodeURIComponent(reference)}?sig=${encodeURIComponent(sig!)}`;
  return (
    <Card className="mx-auto max-w-md text-center">
      <h1 className="text-xl font-bold">{t("Payment receipt")}</h1>
      <p className="mt-1 font-mono text-sm text-slate-500">{t("Receipt {reference}", { reference })}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- generated per request, signed URL */}
      <img
        src={base}
        alt={t("Payment receipt")}
        className="mt-4 w-full rounded-xl border border-slate-200"
      />
      <a href={`${base}&download=1`} className={buttonClass("primary", "mt-4 w-full")}>
        <Download className="h-4 w-4" /> {t("Download receipt")}
      </a>
    </Card>
  );
}

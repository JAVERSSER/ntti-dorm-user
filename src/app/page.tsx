import { connection } from "next/server";
import { Alert } from "@/components/ui";
import { env } from "@/lib/env";
import { getFormOptions, type FormOptions } from "@/lib/form-data";
import { PaymentForm } from "./payment-form";
import { getT } from "@/i18n/server";

export default async function HomePage() {
  await connection(); // always read the latest rooms / schools / fee
  const t = await getT();

  let options: FormOptions;
  try {
    options = await getFormOptions();
  } catch (error) {
    console.error("[home] options", (error as Error).message);
    return (
      <Alert tone="error" title={t("The form is temporarily unavailable")}>
        {t("Please try again in a few minutes or contact the dormitory office.")}
      </Alert>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* page-intro: hidden on the QR and receipt screens (globals.css). On phones the form starts
          right away with "1 Your details" so it fits on one screen; screen readers still get the title. */}
      <header className="page-intro max-sm:sr-only">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t("Pay dormitory fee")}</h1>
        <p className="mt-1.5 text-sm text-slate-600 sm:text-base">{t("Fill in your details, then scan your QR to pay. Your payment is confirmed automatically.")}</p>
      </header>
      <PaymentForm {...options} testMode={env.paymentTestMode} />
    </div>
  );
}

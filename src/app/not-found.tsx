import Link from "next/link";
import { buttonClass, Card } from "@/components/ui";
import { getT } from "@/i18n/server";

export default async function NotFound() {
  const t = await getT();
  return (
    <Card className="mx-auto max-w-lg text-center">
      <h1 className="text-xl font-bold">{t("Page not found")}</h1>
      <p className="mt-1 text-slate-600">{t("The page you were looking for doesn’t exist.")}</p>
      <Link href="/" className={buttonClass("primary", "mt-4")}>{t("Go to payment form")}</Link>
    </Card>
  );
}

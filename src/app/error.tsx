"use client";

import { RefreshCw } from "lucide-react";
import { Alert, buttonClass, Card } from "@/components/ui";
import { useT } from "@/i18n/client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  return (
    <Card className="mx-auto max-w-lg space-y-4">
      <Alert tone="error" title={t("Something went wrong")}>
        {t("A temporary problem occurred. Please try again.")}
      </Alert>
      <button type="button" onClick={reset} className={buttonClass("primary", "w-full")}>
        <RefreshCw className="size-5" aria-hidden /> {t("Try again")}
      </button>
    </Card>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("error");
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) void import("@sentry/nextjs").then((S) => S.captureException(error));
  }, [error]);
  return (
    <main className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-4xl">{t("title")}</h1>
      <p className="mt-3 text-ink-soft">{t("body")}</p>
      <Button size="lg" className="mt-8" onClick={reset}>
        {t("retry")}
      </Button>
    </main>
  );
}

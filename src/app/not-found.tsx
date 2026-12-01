import { useTranslations } from "next-intl";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("notFound");
  return (
    <main className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-4xl">{t("title")}</h1>
      <p className="mt-3 text-ink-soft">{t("body")}</p>
      <Link href="/" className={buttonClasses("primary", "lg", "mt-8")}>
        {t("home")}
      </Link>
    </main>
  );
}

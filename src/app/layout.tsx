import type { Metadata, Viewport } from "next";
import { Figtree, Fraunces } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { AnalyticsProvider } from "@/components/analytics-provider";
import { site } from "@/config/site";
import { THEME_COLORS, themeInitScript } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
  title: { default: site.name, template: `%s · ${site.name}` },
  robots: { index: true, follow: true },
};

const display = Fraunces({ subsets: ["latin", "latin-ext"], style: ["normal", "italic"], variable: "--font-display", display: "swap" });
const body = Figtree({ subsets: ["latin", "latin-ext"], variable: "--font-body", display: "swap" });

export const viewport: Viewport = { themeColor: THEME_COLORS.light, width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Customer pages get their locale from the URL; admin/dev routes fall back to English.
  // The [locale] layout provides its own messages; this provider serves admin/dev and the root error pages.
  const locale = await getLocale();
  return (
    // suppressHydrationWarning: the theme script may set data-theme before React hydrates.
    <html lang={locale} suppressHydrationWarning className={`${display.variable} ${body.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-dvh">
        <NextIntlClientProvider>
          <AnalyticsProvider />
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

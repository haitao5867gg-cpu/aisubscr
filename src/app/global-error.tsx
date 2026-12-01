"use client";

import { useEffect, useState } from "react";
import { ErrorState } from "@/components/ErrorState";
import { LocaleProvider } from "@/components/LocaleProvider";
import type { Locale } from "@/i18n";
import "./globals.css";
import "./(shop)/storefront.css";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [locale, setLocale] = useState<Locale>("zh");
  useEffect(() => {
    const match = document.cookie.match(/(?:^|; )aisubscr-locale=(en|zh)/);
    if (match?.[1] === "en") setLocale("en");
  }, []);

  return (
    <html lang={locale === "en" ? "en" : "zh-CN"}>
      <body>
        <main className="storefront">
          <div className="container store-fallback">
            <LocaleProvider locale={locale}><ErrorState reset={reset} /></LocaleProvider>
          </div>
        </main>
      </body>
    </html>
  );
}

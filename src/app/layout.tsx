import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { AnalyticsBeacon } from "@/components/AnalyticsBeacon";
import { LocaleProvider } from "@/components/LocaleProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { siteShareImage } from "@/lib/seo";
import { isStaging, siteUrl } from "@/lib/site";
import "./globals.css";

// Nonce-based CSP is minted per request. A static shell would ship scripts
// without that nonce and the browser would block them.
export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8f7" },
    { media: "(prefers-color-scheme: dark)", color: "#10211c" },
  ],
};

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const t = getDict(locale);
  return {
    metadataBase: new URL(siteUrl()),
    title: {
      default: `${t.siteName} — ${t.seo.homeTitle}`,
      template: `%s · ${t.siteName}`,
    },
    description: t.seo.homeDescription,
    applicationName: t.siteName,
    openGraph: {
      type: "website",
      siteName: t.siteName,
      locale: locale === "en" ? "en_US" : "zh_CN",
      images: [siteShareImage],
    },
    twitter: {
      card: "summary_large_image",
      images: [siteShareImage.url],
    },
    robots: { index: !isStaging(), follow: !isStaging() },
  };
}

const themeBoot = `(function(){try{var t=localStorage.getItem("aisubscr-theme")||"system";var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={locale === "en" ? "en" : "zh-CN"} suppressHydrationWarning>
      <body>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeBoot }} />
        <LocaleProvider locale={locale}>
          <ThemeProvider>
            {isStaging() && (
              <div className="environment-banner">
                {locale === "en" ? "Staging · Simulated payments" : "测试环境 · 模拟支付"}
              </div>
            )}
            <AnalyticsBeacon />
            {children}
          </ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}

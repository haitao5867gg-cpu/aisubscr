import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { SupportFab } from "@/components/SupportFab";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { checkoutMethods } from "@/lib/payments";
import { getPublicSettings } from "@/lib/public-content";
import "./storefront.css";

// Shop pages use request locale and session state.
export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const [settings, t] = await Promise.all([getPublicSettings(), getLocale().then(getDict)]);
  const email = settings?.supportEmail?.trim();
  const methods = checkoutMethods();
  const demo = methods.includes("MOCK");

  return (
    <div className="storefront">
      <a className="skip-link" href="#main">{t.common.skipToContent}</a>
      <Header />
      {demo && (
        <div className="store-preview-note">
          <div className="container">
            <strong>{t.storefront.demoLabel}</strong>
            <span>{t.storefront.demoNote}</span>
          </div>
        </div>
      )}
      {!methods.length && <div className="store-preview-note"><div className="container">{t.payment.notReady}</div></div>}
      <AnnouncementBanner />
      <main id="main" className="container main-pad store-main">{children}</main>
      <Footer />
      <SupportFab
        supportEmail={email && email !== "support@example.com" ? email : undefined}
        supportHours={settings?.supportHours?.trim()}
      />
    </div>
  );
}

import Link from "next/link";
import { getPublicSettings } from "@/lib/public-content";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";

export async function Footer() {
  const [t, settings] = await Promise.all([getLocale().then(getDict), getPublicSettings()]);
  const year = new Date().getFullYear();
  const siteName = settings?.siteName || t.siteName;

  return (
    <footer className="store-footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-intro">
            <Link href="/" className="brand store-brand">
              <span className="brand-mark" aria-hidden="true">A</span>
              <span className="brand-name">{siteName}</span>
            </Link>
            <p>{settings?.footerText || t.footer.disclaimer}</p>
          </div>
          <div className="footer-group">
            <strong>{t.footer.products}</strong>
            <Link href="/products">{t.storefront.catalogTitle}</Link>
            <Link href="/cart">{t.nav.cart}</Link>
            <Link href="/blog">{t.nav.blog}</Link>
          </div>
          <div className="footer-group">
            <strong>{t.footer.account}</strong>
            <Link href="/account">{t.nav.account}</Link>
            <Link href="/orders">{t.nav.orders}</Link>
            <Link href="/account/security">{t.security.security}</Link>
          </div>
          <div className="footer-group">
            <strong>{t.footer.support}</strong>
            <Link href="/help">{t.footer.help}</Link>
            <Link href="/help/getting-started">{t.storefront.guideTitle}</Link>
            <Link href="/contact">{t.footer.contact}</Link>
            <Link href="/tickets">{t.nav.tickets}</Link>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {year} {siteName}</span>
          <nav className="footer-links" aria-label={t.footer.terms}>
            <Link href="/terms">{t.footer.terms}</Link>
            <Link href="/privacy">{t.footer.privacy}</Link>
            <Link href="/refund">{t.footer.refund}</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}

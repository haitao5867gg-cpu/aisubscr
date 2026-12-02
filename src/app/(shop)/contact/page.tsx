import type { Metadata } from "next";
import Link from "next/link";
import { ShopIcon } from "@/components/ShopIcon";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { prisma } from "@/lib/db";
import { getPublicSettings } from "@/lib/public-content";
import { contactEmailOf } from "@/lib/site-settings";
import { telegramSupportUrl } from "@/lib/site";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.contactTitle, description: t.seo.contactDescription, path: "/contact" });
}

export default async function ContactPage() {
  const [t, settings] = await Promise.all([getLocale().then(getDict), getPublicSettings()]);
  const legacyQr = settings?.qrImageUrl ? null : await prisma.siteSetting.findUnique({
    where: { id: "default" },
    select: { qrImageData: true, qrImageMime: true },
  });
  const email = settings ? contactEmailOf(settings) : "";
  const rows = [
    { label: t.contact.wechat, value: settings?.wechatId?.trim() },
    { label: t.contact.qq, value: settings?.qq?.trim() },
    { label: t.contact.email, value: email === "support@example.com" ? "" : email, email: true },
    { label: t.support.hours, value: settings?.supportHours?.trim() },
  ].filter((row) => row.value);
  const qrImage = settings?.qrImageUrl || (legacyQr?.qrImageData && legacyQr.qrImageMime ? "/api/contact-qr" : null);

  return (
    <div className="store-help">
      <header className="store-page-intro">
        <h1 className="page-title">{t.contact.title}</h1>
        <p className="page-desc">{t.pilot.supportLead}</p>
      </header>
      <div className="support-grid">
        <section className="card support-card">
          <h2>{t.pilot.beforePurchase}</h2>
          <p>{t.pilot.beforePurchaseLead}</p>
          <a className="btn btn-secondary" href={telegramSupportUrl} target="_blank" rel="noopener noreferrer">
            <ShopIcon name="chat" />
            {t.storefront.telegramSupport}
          </a>
          {rows.length > 0 && (
            <dl className="support-channels">
              {rows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.email ? <a className="text-link" href={"mailto:" + row.value}>{row.value}</a> : row.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {qrImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qrImage} alt={t.contact.qr} width={180} height={180} className="support-qr" />
          )}
        </section>
        <section className="card support-card">
          <span className="service-icon"><ShopIcon name="chat" /></span>
          <h2>{t.nav.tickets}</h2>
          <p>{t.pilot.afterPurchaseLead}</p>
          <div className="row support-actions">
            <Link href="/tickets/new" className="btn btn-primary">{t.ticket.newTicket}</Link>
            <Link href="/tickets" className="btn btn-secondary">{t.storefront.supportAction}</Link>
          </div>
        </section>
      </div>
    </div>
  );
}

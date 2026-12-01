import type { Metadata } from "next";
import Link from "next/link";
import { ShopIcon, type ShopIconName } from "@/components/ShopIcon";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { getPublishedFaqs } from "@/lib/public-content";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.helpTitle, description: t.seo.helpDescription, path: "/help" });
}

export default async function HelpPage() {
  const [t, entries] = await Promise.all([getLocale().then(getDict), getPublishedFaqs()]);
  const links: { href: string; icon: ShopIconName; title: string; description: string }[] = [
    { href: "/orders", icon: "order", title: t.nav.orders, description: t.storefront.ordersLead },
    { href: "/blog", icon: "book", title: t.home.ctaBlog, description: t.storefront.guideLead },
    { href: "/contact", icon: "chat", title: t.contact.title, description: t.storefront.supportLead },
  ];

  return (
    <div className="store-help">
      <header className="store-page-intro">
        <h1 className="page-title">{t.help.title}</h1>
        <p className="page-desc">{t.storefront.helpLead}</p>
      </header>
      <div className="store-shortcuts">
        {links.map((link) => (
          <Link className="card service-link" key={link.href} href={link.href}>
            <span className="service-icon"><ShopIcon name={link.icon} /></span>
            <span>
              <strong>{link.title}</strong>
              <span className="service-description">{link.description}</span>
            </span>
          </Link>
        ))}
      </div>
      <section className="store-section" aria-labelledby="help-questions">
        <div className="store-section-head">
          <h2 id="help-questions">{t.storefront.faqTitle}</h2>
        </div>
        <div className="card storefront-faq">
          {entries.length ? entries.map((entry) => (
            <details key={entry.id} className="faq-item">
              <summary>{entry.question}</summary>
              <p>{entry.answer}</p>
            </details>
          )) : <p className="muted">{t.help.empty}</p>}
        </div>
      </section>
    </div>
  );
}

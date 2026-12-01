import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { ShopIcon, type ShopIconName } from "@/components/ShopIcon";
import { ShopSearchForm } from "@/components/ShopSearchForm";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { getPublishedFaqs } from "@/lib/public-content";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.helpTitle, description: t.seo.helpDescription, path: "/help" });
}

export default async function HelpPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const [t, entries, params] = await Promise.all([getLocale().then(getDict), getPublishedFaqs(), searchParams]);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const keyword = query.toLowerCase();
  const publishedQuestions = new Set(entries.map((entry) => entry.question.trim().toLowerCase()));
  const faq = [
    ...entries.map(({ id, question, answer }) => ({ id, question, answer })),
    ...t.storefront.quickFaq
      .filter((entry) => !publishedQuestions.has(entry.question.trim().toLowerCase()))
      .map((entry) => ({ ...entry, id: entry.question })),
  ].filter(({ question, answer }) => (question + " " + answer).toLowerCase().includes(keyword));
  const links: { href: string; icon: ShopIconName; title: string; description: string }[] = [
    { href: "/orders", icon: "order", title: t.nav.orders, description: t.storefront.ordersLead },
    { href: "/help/getting-started", icon: "book", title: t.storefront.guideTitle, description: t.storefront.guideLead },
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
      <section className="store-section help-questions" aria-labelledby="help-questions">
        <div className="store-section-head">
          <h2 id="help-questions">{t.storefront.faqTitle}</h2>
          <ShopSearchForm action="/help" label={t.storefront.faqSearch} placeholder={t.storefront.faqSearchPlaceholder} submitLabel={t.storefront.searchAction} query={query} />
        </div>
        {faq.length > 0 ? (
          <div className="card storefront-faq">
            {faq.map((entry) => (
              <details key={entry.id} className="faq-item">
                <summary>{entry.question}</summary>
                <p>{entry.answer}</p>
              </details>
            ))}
          </div>
        ) : (
          <EmptyState title={t.storefront.faqNoMatches} href="/help" action={t.storefront.clearFilters} />
        )}
      </section>
    </div>
  );
}

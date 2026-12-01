import type { Metadata } from "next";
import Link from "next/link";
import { ShopIcon, type ShopIconName } from "@/components/ShopIcon";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { pageMeta } from "@/lib/seo";
import { getSession } from "@/lib/session";

const guidePath = "/help/getting-started";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.storefront.guideTitle, description: t.storefront.guidePageLead, path: guidePath });
}

export default async function GettingStartedPage() {
  const [t, session] = await Promise.all([getLocale().then(getDict), getSession()]);
  const steps: { icon: ShopIconName; title: string; body: string; href: string; action: string }[] = [
    {
      icon: "bag",
      title: t.storefront.browse,
      body: t.storefront.guideBrowse,
      href: "/products",
      action: t.storefront.catalogTitle,
    },
    {
      icon: "account",
      title: t.storefront.guideAccountTitle,
      body: t.storefront.guideAccount,
      href: session.isLoggedIn ? "/account" : "/register",
      action: session.isLoggedIn ? t.nav.account : t.auth.registerTitle,
    },
    {
      icon: "order",
      title: t.storefront.guideOrdersTitle,
      body: t.storefront.guideOrders,
      href: "/orders",
      action: t.nav.orders,
    },
    {
      icon: "chat",
      title: t.storefront.guideSupportTitle,
      body: t.storefront.guideSupport,
      href: "/tickets/new",
      action: t.ticket.newTicket,
    },
  ];

  return (
    <div className="store-help">
      <p className="store-breadcrumb"><Link href="/help">{t.help.title}</Link></p>
      <header className="store-page-intro">
        <h1 className="page-title">{t.storefront.guideTitle}</h1>
        <p className="page-desc">{t.storefront.guidePageLead}</p>
      </header>
      <ol className="guide-flow" role="list" aria-label={t.storefront.guideTitle}>
        {steps.map((step) => (
          <li className="card guide-step" key={step.href}>
            <span className="service-icon"><ShopIcon name={step.icon} /></span>
            <h2>{step.title}</h2>
            <p>{step.body}</p>
            <Link href={step.href} className="btn btn-secondary">{step.action}</Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

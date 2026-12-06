import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { JsonLd } from "@/components/JsonLd";
import { PlanCard } from "@/components/PlanCard";
import { ShopIcon, type ShopIconName } from "@/components/ShopIcon";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { checkoutMethods } from "@/lib/payments";
import { getActiveProducts, getPublicSettings } from "@/lib/public-content";
import { organizationJsonLd, pageMeta } from "@/lib/seo";
import { siteUrl, telegramSupportUrl } from "@/lib/site";
import heroArtwork from "../../../public/brand/subscription-workspace.webp";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  if (checkoutMethods().includes("MOCK")) {
    return pageMeta({ title: t.pilot.name, description: t.pilot.homeLead, path: "/" });
  }
  return pageMeta({ title: t.seo.homeTitle, description: t.seo.homeDescription, path: "/" });
}

export default async function HomePage() {
  const [t, catalog, settings] = await Promise.all([
    getLocale().then(getDict),
    getActiveProducts(),
    getPublicSettings(),
  ]);
  const products = catalog.slice(0, 6);
  const demo = checkoutMethods().includes("MOCK");
  const origin = siteUrl();
  const links: { href: string; icon: ShopIconName; title: string; description: string }[] = [
    { href: "/orders", icon: "order", title: t.nav.orders, description: t.storefront.ordersLead },
    { href: "/help/getting-started", icon: "book", title: t.storefront.guideTitle, description: t.storefront.guideLead },
    { href: "/help", icon: "help", title: t.help.title, description: t.storefront.helpLead },
  ];

  return (
    <div className="store-home">
      <JsonLd
        data={organizationJsonLd({
          name: settings?.siteName || t.siteName,
          url: origin,
          email: settings?.supportEmail || "support@example.com",
          logo: origin + "/icon-192.png",
        })}
      />
      <section className="store-hero">
        <div className="store-hero-copy">
          {demo && <span className="badge badge-mock pilot-status">{t.pilot.stage}</span>}
          {demo
            ? <h1>{t.pilot.name}</h1>
            : <h1>{t.storefront.heroLead}<br /><span>{t.storefront.heroFocus}</span></h1>}
          <p>{demo ? t.pilot.homeLead : t.storefront.heroDescription}</p>
          <div className="store-hero-actions">
            <Link href={demo ? "/claude-pro" : "/products"} className="btn btn-primary">
              {demo ? t.pilot.viewPlan : t.storefront.browse}
            </Link>
            <Link href={demo ? "/products" : "/help"} className="btn btn-secondary">
              {demo ? t.pilot.sampleOrders : t.help.title}
            </Link>
          </div>
          <a
            className="store-hero-support text-link"
            href={telegramSupportUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ShopIcon name="chat" />
            {t.storefront.telegramSupport}
          </a>
        </div>
        <div className="store-hero-art" aria-hidden="true">
          <Image
            src={heroArtwork}
            alt=""
            fill
            priority
            sizes="(max-width: 700px) 100vw, (max-width: 1200px) 46vw, 590px"
          />
        </div>
      </section>

      <section className="store-section" aria-labelledby="featured-title">
        <div className="store-section-head">
          <div>
            <h2 id="featured-title">{demo ? t.pilot.sampleCatalog : t.storefront.catalogTitle}</h2>
            <p>{demo ? t.pilot.sampleLead : t.storefront.catalogLead}</p>
          </div>
          <Link href="/products" className="btn btn-secondary">{t.storefront.allProductsLink}</Link>
        </div>
        {products.length ? (
          <div className="plan-grid">{products.map((product) => <PlanCard key={product.id} product={product} t={t} demo={demo} />)}</div>
        ) : (
          <EmptyState title={t.shop.noProducts} />
        )}
      </section>

      <section className="store-section store-shortcuts" aria-label={t.footer.support}>
        {links.map((link) => (
          <Link key={link.href} href={link.href} className="card service-link">
            <span className="service-icon"><ShopIcon name={link.icon} /></span>
            <span>
              <strong>{link.title}</strong>
              <span className="service-description">{link.description}</span>
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}

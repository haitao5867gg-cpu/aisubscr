import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { ProductArtwork } from "@/components/ProductArtwork";
import { PurchasePanel } from "@/components/PurchasePanel";
import { ShopIcon } from "@/components/ShopIcon";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { inStock } from "@/lib/catalog";
import { OfferDetails } from "@/components/OfferDetails";
import { checkoutOfferAllowed } from "@/lib/offer-terms";
import { checkoutMethods, salesMode } from "@/lib/payments";
import { getActiveProduct, getPublicSettings } from "@/lib/public-content";
import { pageMeta, productJsonLd } from "@/lib/seo";
import { getSession } from "@/lib/session";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const [product, t] = await Promise.all([getActiveProduct(id), getLocale().then(getDict)]);
  return pageMeta({
    title: product?.name || t.seo.productsTitle,
    description: product?.description.replace(/\s+/g, " ").slice(0, 160) || t.seo.productFallback,
    path: "/products/" + id,
  });
}

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, product, session, settings] = await Promise.all([
    getLocale().then(getDict), getActiveProduct(id), getSession(), getPublicSettings(),
  ]);
  if (!product) notFound();
  const available = inStock(product);
  const methods = checkoutMethods();
  const demo = methods.includes("MOCK");
  const canCheckout = methods.length > 0 && checkoutOfferAllowed(product, salesMode());

  return (
    <div>
      <JsonLd
        data={productJsonLd({
          name: product.name,
          description: product.description,
          sku: product.id,
          priceCents: product.priceCents,
          url: siteUrl() + "/products/" + product.id,
          image: product.imageUrl,
          inStock: available && canCheckout && !demo,
          brand: settings?.siteName || t.siteName,
        })}
      />
      <p className="store-breadcrumb">
        <Link href="/products">{t.storefront.catalogTitle}</Link>
        <span aria-hidden="true">/</span>
        <span>{t.product.detail}</span>
      </p>
      <div className="detail-grid store-detail">
        <div className="card detail-product">
          <ProductArtwork imageUrl={product.imageUrl} isSubscription={product.isSubscription} />
          <div className="detail-product-copy">
            <div className="plan-meta">
              <span>{product.isSubscription ? t.storefront.subscription : t.storefront.oneTime}</span>
              <span className={available ? "plan-stock" : "plan-stock unavailable"}>
                {available ? t.storefront.available : t.storefront.soldOut}
              </span>
            </div>
            <h1 className="page-title">{product.name}</h1>
          </div>
        </div>
        <PurchasePanel
          productId={product.id}
          priceCents={product.priceCents}
          isSubscription={product.isSubscription && !product.usesAccountStock}
          loggedIn={Boolean(session.isLoggedIn)}
          inStock={available}
          stock={product.stock}
          canCheckout={canCheckout}
          demo={demo}
        />
        <div className="detail-main stack">
          <section className="card detail-product-copy">
            <h2>{t.storefront.productInfo}</h2>
            <p>{product.description}</p>
            <OfferDetails terms={product} t={t} />
          </section>
          <div className="card detail-service">
            <span className="service-icon"><ShopIcon name="help" /></span>
            <div>
              <h2>{t.help.title}</h2>
              <p>{t.storefront.helpLead}</p>
            </div>
            <Link href="/help" className="btn btn-secondary">{t.help.title}</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

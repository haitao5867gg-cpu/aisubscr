import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { PlanCard } from "@/components/PlanCard";
import { ShopSearchForm } from "@/components/ShopSearchForm";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { getActiveProducts } from "@/lib/public-content";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.productsTitle, description: t.seo.productsDescription, path: "/products" });
}

function catalogHref(type: string, query: string) {
  const params = new URLSearchParams();
  if (type !== "all") params.set("type", type);
  if (query) params.set("q", query);
  const search = params.toString();
  return search ? "/products?" + search : "/products";
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string | string[]; q?: string | string[] }>;
}) {
  const [t, products, params] = await Promise.all([
    getLocale().then(getDict),
    getActiveProducts(),
    searchParams,
  ]);
  const type = params.type === "subscription" || params.type === "one-time" ? params.type : "all";
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const keyword = query.toLowerCase();
  const visible = products.filter((product) => {
    if (type === "subscription" && !product.isSubscription) return false;
    if (type === "one-time" && product.isSubscription) return false;
    return !keyword || (product.name + " " + product.description).toLowerCase().includes(keyword);
  });
  const types = [
    { id: "all", label: t.storefront.allProducts },
    { id: "subscription", label: t.storefront.subscription },
    { id: "one-time", label: t.storefront.oneTime },
  ];
  const filtered = type !== "all" || Boolean(query);

  return (
    <div className="store-catalog">
      <header className="store-page-intro">
        <h1 className="page-title">{t.storefront.catalogTitle}</h1>
        <p className="page-desc">{t.storefront.catalogLead}</p>
      </header>
      <div className="card catalog-tools">
        <nav className="catalog-types" aria-label={t.storefront.catalogFilter}>
          {types.map((item) => (
            <Link
              key={item.id}
              href={catalogHref(item.id, query)}
              aria-current={item.id === type ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <ShopSearchForm
          action="/products"
          label={t.storefront.searchLabel}
          placeholder={t.storefront.searchPlaceholder}
          submitLabel={t.storefront.searchAction}
          query={query}
          filters={type === "all" ? undefined : { type }}
        />
      </div>
      <section aria-labelledby="catalog-results">
        <div className="catalog-results">
          <h2 id="catalog-results">{t.storefront.searchCount.replace("{count}", String(visible.length))}</h2>
          {filtered && <Link className="text-link" href="/products">{t.storefront.clearFilters}</Link>}
        </div>
        {visible.length ? (
          <div className="plan-grid">{visible.map((product) => <PlanCard key={product.id} product={product} />)}</div>
        ) : (
          <EmptyState title={filtered ? t.storefront.noMatches : t.shop.noProducts} />
        )}
      </section>
    </div>
  );
}

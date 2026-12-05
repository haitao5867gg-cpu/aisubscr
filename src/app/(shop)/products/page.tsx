import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { PaginationControls } from "@/components/PaginationControls";
import { PlanCard } from "@/components/PlanCard";
import { ShopSearchForm } from "@/components/ShopSearchForm";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { parseListPage } from "@/lib/list-page";
import { checkoutMethods } from "@/lib/payments";
import { getActiveProducts } from "@/lib/public-content";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 12;

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.productsTitle, description: t.seo.productsDescription, path: "/products" });
}

function catalogHref(type: string, query: string, sort: string, page = 1) {
  const params = new URLSearchParams();
  if (type !== "all") params.set("type", type);
  if (query) params.set("q", query);
  if (sort !== "default") params.set("sort", sort);
  if (page !== 1) params.set("page", String(page));
  const search = params.toString();
  return search ? "/products?" + search : "/products";
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string | string[]; q?: string | string[]; sort?: string | string[]; page?: string | string[] }>;
}) {
  const [t, products, params] = await Promise.all([
    getLocale().then(getDict),
    getActiveProducts(),
    searchParams,
  ]);
  const type = params.type === "subscription" || params.type === "one-time" ? params.type : "all";
  const demo = checkoutMethods().includes("MOCK");
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const sort = params.sort === "price-low" || params.sort === "price-high" ? params.sort : "default";
  const keyword = query.toLowerCase();
  const visible = products.filter((product) => {
    if (type === "subscription" && !product.isSubscription) return false;
    if (type === "one-time" && product.isSubscription) return false;
    return !keyword || (product.name + " " + product.description).toLowerCase().includes(keyword);
  });
  if (sort === "price-low") visible.sort((first, second) => first.priceCents - second.priceCents);
  if (sort === "price-high") visible.sort((first, second) => second.priceCents - first.priceCents);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const page = Math.min(parseListPage(params.page), pageCount);
  const pageProducts = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const types = [
    { id: "all", label: t.storefront.allProducts },
    { id: "subscription", label: t.storefront.subscription },
    { id: "one-time", label: t.storefront.oneTime },
  ];
  const sortOptions = [
    { id: "default", label: t.storefront.sortDefault },
    { id: "price-low", label: t.storefront.sortPriceLow },
    { id: "price-high", label: t.storefront.sortPriceHigh },
  ];
  const filtered = type !== "all" || Boolean(query);
  const searchFilters = {
    ...(type !== "all" && { type }),
    ...(sort !== "default" && { sort }),
  };

  const search = (
    <ShopSearchForm
      action="/products"
      label={t.storefront.searchLabel}
      placeholder={t.storefront.searchPlaceholder}
      submitLabel={t.storefront.searchAction}
      query={query}
      filters={searchFilters}
    />
  );
  const categories = (
    <nav className="catalog-types" aria-label={t.storefront.catalogFilter}>
      {types.map((item) => (
        <Link key={item.id} href={catalogHref(item.id, query, sort)} aria-current={item.id === type ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
  const sortLinks = visible.length > 0 && (
    <nav className="catalog-types catalog-sorts" aria-label={t.storefront.catalogSort}>
      {sortOptions.map((option) => (
        <Link
          key={option.id}
          href={catalogHref(type, query, option.id)}
          aria-current={option.id === sort ? "page" : undefined}
        >
          {option.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="store-catalog">
      <header className="store-page-intro catalog-intro">
        <h1 className="page-title">{t.storefront.catalogTitle}</h1>
        <div className="catalog-intro-followup">
          <p className="page-desc">{demo ? t.pilot.sampleCharge : t.storefront.catalogLead}</p>
          {demo && <Link className="text-link" href="/claude-pro">{t.pilot.name}</Link>}
        </div>
      </header>
      <div className="card catalog-tools catalog-desktop-tools">{categories}{search}</div>
      <details className="card catalog-mobile-tools">
        <summary>{t.storefront.compactFilters}</summary>
        <div className="catalog-mobile-fields">{categories}{search}{sortLinks}</div>
      </details>
      <section aria-labelledby="catalog-results">
        <div className="catalog-results">
          <h2 id="catalog-results">{t.storefront.searchCount.replace("{count}", String(visible.length))}</h2>
          <div className="catalog-desktop-sorts">{sortLinks}</div>
          {(filtered || sort !== "default") && <Link className="text-link" href="/products">{t.storefront.clearFilters}</Link>}
        </div>
        {visible.length ? (
          <div className="plan-grid">{pageProducts.map((product) => <PlanCard key={product.id} product={product} t={t} demo={demo} />)}</div>
        ) : (
          <EmptyState title={filtered ? t.storefront.noMatches : t.shop.noProducts} />
        )}
        <PaginationControls
          label={t.storefront.catalogPagination}
          labels={t.storefront}
          page={page}
          previousHref={page > 1 ? catalogHref(type, query, sort, page - 1) : undefined}
          nextHref={page < pageCount ? catalogHref(type, query, sort, page + 1) : undefined}
        />
      </section>
    </div>
  );
}

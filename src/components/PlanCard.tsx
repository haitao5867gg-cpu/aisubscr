import Link from "next/link";
import { formatRmb } from "@/lib/money";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { ProductArtwork } from "./ProductArtwork";

export async function PlanCard({
  product,
}: {
  product: {
    id: string;
    name: string;
    description: string;
    priceCents: number;
    isSubscription: boolean;
    stock?: number | null;
    imageUrl?: string | null;
  };
}) {
  const t = getDict(await getLocale());
  const outOfStock = product.stock === 0;

  return (
    <article className="card plan-card">
      <ProductArtwork imageUrl={product.imageUrl} isSubscription={product.isSubscription} />
      <div className="plan-body">
        <div className="plan-meta">
          <span>{product.isSubscription ? t.storefront.subscription : t.storefront.oneTime}</span>
          <span className={outOfStock ? "plan-stock unavailable" : "plan-stock"}>
            {outOfStock ? t.storefront.soldOut : t.storefront.available}
          </span>
        </div>
        <h3>{product.name}</h3>
        <p className="plan-description">{product.description}</p>
        <div className="plan-actions">
          <p className="plan-card-price">
            <strong>{formatRmb(product.priceCents)}</strong>
            {product.isSubscription && <span>{t.shop.perMonth}</span>}
          </p>
          <Link
            href={"/products/" + product.id}
            className="btn btn-secondary"
            aria-label={t.storefront.details + " · " + product.name}
          >
            {t.storefront.details}
          </Link>
        </div>
      </div>
    </article>
  );
}

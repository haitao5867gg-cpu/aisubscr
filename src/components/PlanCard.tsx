import Link from "next/link";
import { formatRmb } from "@/lib/money";
import type { Dict } from "@/i18n";
import { inStock } from "@/lib/catalog";
import { ProductArtwork } from "./ProductArtwork";

const DESCRIPTION_LIMIT = 160;

function descriptionPreview(description: string) {
  const text = description.trim().replace(/\s+/g, " ");
  const characters = Array.from(text);
  if (characters.length <= DESCRIPTION_LIMIT) return text;
  return characters.slice(0, DESCRIPTION_LIMIT).join("").trimEnd() + "…";
}

export function PlanCard({
  product,
  t,
}: {
  t: Dict;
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
  const outOfStock = !inStock({ stock: product.stock ?? null });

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
        <p className="plan-description">{descriptionPreview(product.description)}</p>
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

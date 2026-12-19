"use client";

import { useRef, useState } from "react";
import { isLowStock } from "@/lib/admin-stats";
import { formatRmb } from "@/lib/money";
import { AdminProductForm, type ProductSeed } from "./AdminProductForm";
import { useDict } from "./LocaleProvider";
import Link from "next/link";
import { Catalog } from "./admin/Catalog";

export function AdminProductList({
  initialProducts,
  staging = false,
}: {
  initialProducts: ProductSeed[];
  staging?: boolean;
}) {
  const t = useDict();
  const [products, setProducts] = useState(initialProducts);
  const latestRequest = useRef(0);

  async function refreshProducts() {
    const request = ++latestRequest.current;
    const response = await fetch("/api/admin/products", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load the product list");
    const data: { products: ProductSeed[] } = await response.json();
    if (request === latestRequest.current) setProducts(data.products);
  }

  if (staging)
    return (
      <div className="stack">
        <h1 className="page-title">{t.admin.products}</h1>
        <Catalog
          icon="products"
          name={t.admin.newProduct}
          warning={t.admin.lowStock}
          states={[t.admin.listed, t.admin.unlisted]}
          extra={
            <Link className="btn btn-secondary" href="/admin/ai-accounts">
              {t.admin.manageAccountStock}
            </Link>
          }
          add={(done) => (
            <AdminProductForm
              onSaved={async () => {
                await refreshProducts();
                done();
              }}
            />
          )}
          entries={products.map((product) => ({
            id: product.id,
            title: product.name,
            active: product.active,
            meta:
              formatRmb(product.priceCents) +
              " · " +
              t.admin.stock +
              " " +
              (product.stock ?? t.admin.unlimited),
            caption:
              t.admin.sortOrder +
              " " +
              product.sortOrder +
              (product.usesAccountStock ? " · " + t.admin.aiAccounts.title : ""),
            warning: isLowStock(product) ? t.admin.lowStock : undefined,
            editor: <AdminProductForm product={product} onSaved={refreshProducts} />,
          }))}
        />
      </div>
    );
  return (
    <div className="stack">
      <h1 className="page-title">{t.admin.products}</h1>
      <AdminProductForm onSaved={refreshProducts} />
      {!products.length && <p className="muted">{t.admin.empty}</p>}
      {products.map((product) => (
        <details key={product.id} className="card" style={{ padding: "0.4rem 1rem 1rem" }}>
          <summary
            className="row"
            style={{ justifyContent: "space-between", minHeight: 44, cursor: "pointer" }}
          >
            <strong>{product.name}</strong>
            <span className="muted">
              {formatRmb(product.priceCents)} · {product.active ? t.admin.listed : t.admin.unlisted}
              {product.stock === null ? "" : ` · ${t.admin.stock} ${product.stock}`}
              {isLowStock(product) ? ` · ${t.admin.lowStock}` : ""}
              {` · ${t.admin.sortOrder} ${product.sortOrder}`}
            </span>
          </summary>
          <AdminProductForm product={product} onSaved={refreshProducts} />
        </details>
      ))}
    </div>
  );
}

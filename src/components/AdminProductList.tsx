"use client";

import { useRef, useState } from "react";
import { isLowStock } from "@/lib/admin-stats";
import { formatRmb } from "@/lib/money";
import { AdminProductForm, type ProductSeed } from "./AdminProductForm";
import { useDict } from "./LocaleProvider";

export function AdminProductList({ initialProducts }: { initialProducts: ProductSeed[] }) {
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

  return (
    <div className="stack">
      <h1 className="page-title">{t.admin.products}</h1>
      <AdminProductForm onSaved={refreshProducts} />
      {!products.length && <p className="muted">{t.admin.empty}</p>}
      {products.map((product) => (
        <details key={product.id} className="card" style={{ padding: "0.4rem 1rem 1rem" }}>
          <summary className="row" style={{ justifyContent: "space-between", minHeight: 44, cursor: "pointer" }}>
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

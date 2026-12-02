"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useDict } from "@/components/LocaleProvider";

export function CartLineControls({ productId, quantity }: { productId: string; quantity: number }) {
  const zh = useDict();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState("");
  const updating = busy || refreshing;

  async function setQty(next: number) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/cart", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, quantity: Math.max(0, next) }),
      });
      if (!res.ok) {
        setError(zh.shop.cartUpdateFailed);
        return;
      }
      startTransition(() => router.refresh());
    } catch {
      setError(zh.common.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cart-line-controls stack" aria-busy={updating}>
      <div className="row">
        <div className="qty">
          <button type="button" aria-label={zh.common.decrease} disabled={updating} onClick={() => setQty(quantity - 1)}>
            −
          </button>
          <span aria-live="polite">{quantity}</span>
          <button type="button" aria-label={zh.common.increase} disabled={updating} onClick={() => setQty(quantity + 1)}>
            +
          </button>
        </div>
        <button type="button" className="qty-remove" disabled={updating} onClick={() => setQty(0)}>
          {zh.cart.remove}
        </button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}

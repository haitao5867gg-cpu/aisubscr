"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDict } from "@/components/LocaleProvider";
import { useCartActions } from "./CartActions";
import { useClientReady } from "./useClientReady";

export function CartLineControls({ productId, quantity }: { productId: string; quantity: number }) {
  const zh = useDict();
  const router = useRouter();
  const { busy, run, replaceLines, reload } = useCartActions();
  const ready = useClientReady();
  const [error, setError] = useState("");
  const updating = !ready || busy;

  function setQty(next: number) {
    run(async () => {
      setError("");
      try {
        const res = await fetch("/api/cart", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId, quantity: Math.max(0, next) }),
          signal: AbortSignal.timeout(12_000),
        });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.lines)) {
          setError(data.error || zh.shop.cartUpdateFailed);
          return;
        }
        replaceLines(data.lines);
        router.refresh();
      } catch {
        setError(zh.common.requestFailed);
        await reload().catch(() => undefined);
      }
    });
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

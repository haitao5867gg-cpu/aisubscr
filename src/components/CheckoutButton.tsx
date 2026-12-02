"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDict } from "@/components/LocaleProvider";
import type { CheckoutQuote } from "@/lib/checkout";
import { useCartActions } from "./CartActions";
import { useClientReady } from "./useClientReady";

export function CheckoutButton({ label, couponCode, expected, disabled, onQuoteChanged }: {
  label?: string;
  couponCode?: string;
  expected: CheckoutQuote;
  disabled: boolean;
  onQuoteChanged: () => void;
}) {
  const zh = useDict();
  const router = useRouter();
  const { run, busy, reload } = useCartActions();
  const ready = useClientReady();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="stack">
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <button
        type="button"
        className="btn btn-primary"
        disabled={!ready || busy || disabled}
        onClick={() => run(async () => {
          setSubmitting(true);
          setError("");
          try {
            const res = await fetch("/api/orders", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ couponCode, expected }),
              signal: AbortSignal.timeout(15_000),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              setError(typeof data.error === "string" && data.error ? data.error : zh.shop.orderFailed);
              if (res.status === 409) {
                await reload().catch(() => undefined);
                onQuoteChanged();
              }
              return;
            }
            router.push(`/orders/${data.order.id}`);
            router.refresh();
          } catch {
            setError(zh.common.requestFailed);
          } finally {
            setSubmitting(false);
          }
        })}
      >
        {submitting ? zh.common.loading : label || zh.cart.checkout}
      </button>
    </div>
  );
}

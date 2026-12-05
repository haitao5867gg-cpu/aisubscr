"use client";

import { useState } from "react";
import Link from "next/link";
import { formatRmb } from "@/lib/money";
import { useDict } from "@/components/LocaleProvider";
import { AddToCartButton } from "./AddToCartButton";

export function PurchasePanel({
  productId,
  priceCents,
  isSubscription,
  loggedIn,
  inStock = true,
  stock,
  canCheckout,
  demo,
}: {
  productId: string;
  priceCents: number;
  isSubscription: boolean;
  loggedIn: boolean;
  inStock?: boolean;
  stock?: number | null;
  canCheckout: boolean;
  demo: boolean;
}) {
  const zh = useDict();
  const unit = isSubscription ? zh.shop.periodCount : zh.shop.qtyCount;
  const choices = (isSubscription ? [1, 3, 6] : [1, 2, 3])
    .filter((quantity) => stock == null || quantity <= stock)
    .map((quantity) => ({ qty: quantity, label: unit.replace("{n}", String(quantity)) }));
  const [selectedQuantity, setQty] = useState(1);
  const qty = choices.some((choice) => choice.qty === selectedQuantity) ? selectedQuantity : 1;
  const [intent, setIntent] = useState<"buy" | "renew">("buy");
  const total = priceCents * qty;
  const canBuy = inStock && canCheckout;

  return (
    <aside className="card purchase-panel stack" aria-labelledby="purchase-panel-title">
      <h2 className="purchase-heading" id="purchase-panel-title">{zh.storefront.purchaseInfo}</h2>
      <div>
        <div className="muted" style={{ fontSize: "0.85rem" }}>
          {demo ? zh.pilot.samplePrice : zh.product.price}
        </div>
        <div className="row purchase-price">
          <div className="plan-price" aria-live="polite">{formatRmb(total)}</div>
          {(isSubscription || qty > 1) && (
            <span className="muted" style={{ fontSize: "0.85rem" }}>
              {formatRmb(priceCents)} {isSubscription ? zh.shop.perMonth : `× ${qty}`}
            </span>
          )}
        </div>
        {demo && <div className="muted">{zh.pilot.sampleCharge}</div>}
      </div>

      {canBuy && isSubscription && (
        <div className="stack" style={{ gap: "0.4rem" }}>
          <span className="label" style={{ margin: 0 }}>
            {zh.shop.renewOption}
          </span>
          <div className="segment" role="group" aria-label={zh.shop.renewOption}>
            <button type="button" aria-pressed={intent === "buy"} onClick={() => setIntent("buy")}>
              {zh.shop.buyNew}
            </button>
            <button type="button" aria-pressed={intent === "renew"} onClick={() => setIntent("renew")}>
              {zh.shop.renewExisting}
            </button>
          </div>
        </div>
      )}

      {!inStock && <div className="alert alert-warn" role="status">{zh.shop.outOfStock}</div>}

      {!canCheckout && <div className="alert alert-warn" role="status">{zh.payment.notReady}</div>}

      {canBuy && intent === "buy" ? (
        <>
          <div className="stack" style={{ gap: "0.4rem" }}>
            <span className="label" style={{ margin: 0 }}>
              {isSubscription ? zh.shop.period : zh.cart.quantity}
            </span>
            <div className="segment" role="group" aria-label={isSubscription ? zh.shop.period : zh.cart.quantity}>
              {choices.map((choice) => (
                <button key={choice.qty} type="button" aria-pressed={qty === choice.qty} onClick={() => setQty(choice.qty)}>
                  {choice.label}
                </button>
              ))}
            </div>
            {isSubscription && (
              <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                {zh.shop.periodHint}
              </p>
            )}
          </div>
          <AddToCartButton productId={productId} quantity={qty} label={zh.shop.addCheckout} />
        </>
      ) : canBuy ? (
        <div className="stack" style={{ gap: "0.75rem" }}>
          <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
            {zh.shop.renewHint}
          </p>
          <Link href={loggedIn ? "/orders" : "/login?next=/orders"} className="btn btn-primary">
            {zh.shop.renewGo}
          </Link>
        </div>
      ) : null}
    </aside>
  );
}

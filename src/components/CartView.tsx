"use client";

import Link from "next/link";
import { useDict } from "@/components/LocaleProvider";
import { checkoutCartKey, type CheckoutLine } from "@/lib/checkout";
import { formatRmb } from "@/lib/money";
import { CartActions, useCartActions } from "./CartActions";
import { CartLineControls } from "./CartLineControls";
import { OfferDetails } from "./OfferDetails";
import { CheckoutSummary } from "./CheckoutSummary";

type CartProps = { loggedIn: boolean; email?: string; demo: boolean; canCheckout: boolean };

export function CartView({ initialLines, ...props }: CartProps & { initialLines: CheckoutLine[] }) {
  return (
    <CartActions initialLines={initialLines}>
      <CartContents {...props} />
    </CartActions>
  );
}

function CartContents({ loggedIn, email, demo, canCheckout }: CartProps) {
  const zh = useDict();
  const { lines } = useCartActions();
  const total = lines.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0);
  const cartKey = checkoutCartKey(lines);
  const steps = [
    { label: zh.shop.stepCart, state: lines.length ? "done" : "current" },
    { label: zh.shop.stepAccount, state: !lines.length ? "" : loggedIn ? "done" : "current" },
    { label: zh.shop.stepPlace, state: lines.length && loggedIn ? "current" : "" },
  ];

  return (
    <div>
      <p className="eyebrow">{zh.nav.cart}</p>
      <h1 className="page-title">{zh.shop.checkoutTitle}</h1>
      <ol className="checkout-steps">
        {steps.map((step, index) => (
          <li key={step.label} className={step.state} aria-current={step.state === "current" ? "step" : undefined}>
            {index + 1}. {step.label}
          </li>
        ))}
      </ol>

      {!lines.length ? (
        <div className="card stack" style={{ padding: "1.5rem" }}>
          <p style={{ margin: 0 }}>{zh.cart.empty}</p>
          <Link href="/products" className="btn btn-primary">
            {zh.shop.emptyCta}
          </Link>
        </div>
      ) : (
        <div className="checkout-grid">
          <div className="stack">
            {lines.map((item) => (
              <div key={item.productId} className="card line-item">
                <div>
                  <strong>{item.productName}</strong>
                  <div className="muted" style={{ fontSize: "0.9rem" }}>
                    {formatRmb(item.unitPriceCents)}
                    {item.isSubscription && !item.usesAccountStock ? ` ${zh.shop.perMonth}` : ""}
                  </div>
                  <OfferDetails terms={item} t={zh} />
                </div>
                <strong className="cart-line-total">{formatRmb(item.unitPriceCents * item.quantity)}</strong>
                <CartLineControls productId={item.productId} quantity={item.quantity} />
              </div>
            ))}
            <div className="card" style={{ padding: "1rem 1.1rem" }}>
              <strong>{zh.shop.stepAccount}</strong>
              {loggedIn ? (
                <p className="muted cart-account-email">
                  {zh.shop.accountReady}{zh.common.colon}{email}
                </p>
              ) : (
                <>
                  <p className="muted">{zh.shop.loginNeeded}</p>
                  <div className="row">
                    <Link href="/login?next=/cart" className="btn btn-primary">
                      {zh.shop.loginToPlace}
                    </Link>
                    <Link href="/register?next=/cart" className="btn btn-secondary">
                      {zh.nav.register}
                    </Link>
                  </div>
                </>
              )}
            </div>
          </div>
          <aside className="card summary-card stack">
            <strong>{zh.shop.summary}</strong>
            {lines.map((item) => (
              <div key={item.productId} className="money-row">
                <span className="muted">
                  {item.productName} × {item.quantity}
                </span>
                <span>{formatRmb(item.unitPriceCents * item.quantity)}</span>
              </div>
            ))}
            <CheckoutSummary subtotalCents={total} cartKey={cartKey} loggedIn={loggedIn} demo={demo} canCheckout={canCheckout} />
          </aside>
        </div>
      )}
    </div>
  );
}

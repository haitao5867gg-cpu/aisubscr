"use client";

import { useEffect, useState } from "react";
import { useDict } from "@/components/LocaleProvider";
import { formatRmb } from "@/lib/money";
import { CheckoutButton } from "./CheckoutButton";
import { useCartActions } from "./CartActions";
import { useClientReady } from "./useClientReady";

type CouponRequest = { code: string };
type CouponResult = {
  request: CouponRequest;
  cartKey: string;
} & ({ discountCents: number } | { error: string });

export function CheckoutSummary({ subtotalCents, cartKey, loggedIn, demo, canCheckout }: {
  subtotalCents: number;
  cartKey: string;
  loggedIn: boolean;
  demo: boolean;
  canCheckout: boolean;
}) {
  const t = useDict();
  const ready = useClientReady();
  const { busy, reload } = useCartActions();
  const [code, setCode] = useState("");
  const [request, setRequest] = useState<CouponRequest | null>(null);
  const [result, setResult] = useState<CouponResult | null>(null);
  const current = result && result.request === request && result.cartKey === cartKey ? result : null;
  const calculating = request !== null && current === null;
  const applied = current && "discountCents" in current ? current : null;
  const error = current && "error" in current ? current.error : "";
  const payable = subtotalCents - (applied?.discountCents ?? 0);
  const needsQuote = Boolean(code.trim() && !applied);

  useEffect(() => {
    if (!request || !loggedIn) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    let active = true;
    const key = { request, cartKey };

    async function updateQuote() {
      try {
        const response = await fetch("/api/coupons/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: key.request.code }),
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!active) return;
        if (!response.ok) {
          setResult({ ...key, error: data.error || t.coupon.invalid });
          return;
        }
        const discount = data.quote?.discountCents;
        if (data.cartKey !== cartKey || data.quote?.subtotalCents !== subtotalCents) {
          setResult({ ...key, error: t.shop.quoteChanged });
          await reload().catch(() => undefined);
        } else if (!Number.isInteger(discount) || discount < 0 || discount > subtotalCents) {
          setResult({ ...key, error: t.coupon.invalid });
        } else {
          setResult({ ...key, discountCents: discount });
        }
      } catch {
        if (active) setResult({ ...key, error: t.common.requestFailed });
      } finally {
        window.clearTimeout(timeout);
      }
    }

    void updateQuote();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [request, cartKey, subtotalCents, loggedIn, reload, t]);

  return (
    <div className="stack">
      <div className="money-row">
        <span className="muted">{t.order.subtotal}</span>
        <span>{formatRmb(subtotalCents)}</span>
      </div>
      {loggedIn && (
        <div>
          <label className="label" htmlFor="coupon-code">{t.coupon.label}</label>
          <form
            className="coupon-row"
            method="post"
            onSubmit={(event) => {
              event.preventDefault();
              const next = code.trim().toUpperCase();
              if (!ready || busy || calculating || !next) return;
              setCode(next);
              setRequest({ code: next });
            }}
          >
            <input
              id="coupon-code"
              className="input"
              value={code}
              autoComplete="off"
              enterKeyHint="done"
              placeholder={t.coupon.placeholder}
              disabled={busy}
              onChange={(event) => {
                setCode(event.target.value);
                setRequest(null);
              }}
            />
            <button type="submit" className="btn btn-secondary" disabled={!ready || busy || calculating || !code.trim()}>
              {t.coupon.apply}
            </button>
          </form>
          {code.trim() && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setCode("");
                setRequest(null);
              }}
            >{t.coupon.clear}</button>
          )}
        </div>
      )}
      {applied && (
        <div className="money-row">
          <span className="muted">{t.coupon.applied.replace("{code}", applied.request.code)}</span>
          <strong>-{formatRmb(applied.discountCents)}</strong>
        </div>
      )}
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {needsQuote && !error && !calculating && <p className="muted">{t.coupon.applyBeforeCheckout}</p>}
      <div className="money-row checkout-payable">
        <span>{t.shop.payable}</span>
        <strong className="plan-price" aria-live="polite">
          {calculating ? t.coupon.recalculating : formatRmb(payable)}
        </strong>
      </div>
      {demo && <div className="alert alert-mock">{t.payment.mockNote}</div>}
      {!canCheckout && <div className="alert alert-warn" role="status">{t.payment.notReady}</div>}
      {loggedIn && canCheckout && (
        <CheckoutButton
          label={t.shop.placeOrder}
          couponCode={applied?.request.code}
          expected={{ cartKey, totalCents: payable }}
          disabled={calculating || needsQuote}
          onQuoteChanged={() => setRequest((previous) => previous && { ...previous })}
        />
      )}
    </div>
  );
}

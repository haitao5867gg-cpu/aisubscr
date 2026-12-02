"use client";

import { useState } from "react";
import { useDict } from "@/components/LocaleProvider";
import type { PaymentMethod } from "@/lib/payments";
import { useClientReady } from "./useClientReady";

type Props = {
  orderId: string;
  methods: PaymentMethod[];
  awaitingConfirmation: boolean;
};

export function PayPanel({ orderId, methods, awaitingConfirmation }: Props) {
  const t = useDict();
  const ready = useClientReady();
  const [method, setMethod] = useState(methods[0]);
  const [busy, setBusy] = useState(false);
  const [needsCheck, setNeedsCheck] = useState(awaitingConfirmation);
  const [notice, setNotice] = useState("");
  const id = encodeURIComponent(orderId);
  const labels = { WECHAT: t.payment.wechat, ALIPAY: t.payment.alipay, MOCK: t.common.mockPay };

  function showOrder(paid: boolean) {
    const url = new URL(window.location.href);
    if (paid) url.searchParams.set("paid", "1");
    window.location.replace(url);
  }

  async function checkPayment() {
    setNeedsCheck(true);
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`/api/orders/${id}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
      const data = await response.json();
      const order = data.order;
      if (!response.ok || typeof order?.status !== "string") throw new Error("PAYMENT_STATUS_UNAVAILABLE");
      const demoInProgress = order.status === "PAYING"
        && (order.paymentProvider === "MOCK" || (!order.paymentProvider && methods.includes("MOCK")));
      if (order.status === "PENDING" || demoInProgress) {
        setNeedsCheck(false);
        setNotice(t.payment.canRetry);
      } else if (order.status === "PAYING") {
        setNotice(t.payment.awaitingResult);
      } else {
        showOrder(order.status === "PAID" || order.status === "COMPLETED");
      }
    } catch {
      setNotice(t.payment.statusUnavailable);
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`/api/orders/${id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json();
      if (response.status === 501) {
        setNotice(data.error || t.payment.notReady);
        setBusy(false);
        return;
      }
      if (!response.ok || !data.payment?.redirectUrl) throw new Error("PAYMENT_START_UNCERTAIN");
      const destination = new URL(data.payment.redirectUrl, window.location.origin);
      if (data.payment.mocked === true) {
        if (destination.origin !== window.location.origin || destination.pathname !== `/api/orders/${id}/mock-pay`) {
          throw new Error("INVALID_DEMO_PAYMENT");
        }
        const done = await fetch(destination, { method: "POST", signal: AbortSignal.timeout(15_000) });
        if (!done.ok) throw new Error("MOCK_PAYMENT_UNCERTAIN");
        showOrder(true);
        return;
      }
      if (destination.protocol !== "https:") throw new Error("INVALID_PAYMENT_REDIRECT");
      window.location.assign(destination);
    } catch {
      await checkPayment();
    }
  }

  return (
    <section className="card stack" style={{ padding: "1.25rem" }} aria-labelledby="pay-title" aria-busy={busy}>
      <h2 id="pay-title" style={{ margin: 0, fontSize: "1.1rem" }}>{t.payment.title}</h2>
      {methods.includes("MOCK") && <div className="alert alert-mock">{t.payment.mockNote}</div>}
      {methods.length > 1 && methods.map((value) => (
        <label key={value} className="pay-option">
          <span className="row">
            <input type="radio" name="payment-method" checked={method === value} disabled={busy || needsCheck} onChange={() => setMethod(value)} />
            {labels[value]}
          </span>
        </label>
      ))}
      {(notice || needsCheck) && (
        <div className="alert alert-info" role="status">{notice || t.payment.awaitingResult}</div>
      )}
      <button className="btn btn-primary" disabled={!ready || busy} onClick={needsCheck ? checkPayment : pay}>
        {busy ? t.common.loading : needsCheck ? t.payment.checkStatus : t.order.pay}
      </button>
    </section>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";

function toShanghaiInput(iso: string | null) {
  return iso ? new Date(Date.parse(iso) + 8 * 60 * 60 * 1000).toISOString().slice(0, 16) : "";
}

function fromShanghaiInput(value: string) {
  return value ? new Date(value + "+08:00").toISOString() : null;
}

export function AdminDeliveryForm({ orderId, version, published, requiresExpiry, estimatedAt, subscriptionEndsAt, planName, instructions }: {
  orderId: string;
  version: number;
  published: boolean;
  requiresExpiry: boolean;
  estimatedAt: string | null;
  subscriptionEndsAt: string | null;
  planName: string;
  instructions: string;
}) {
  const t = useDict();
  const router = useRouter();
  const ready = useClientReady();
  const [estimate, setEstimate] = useState(toShanghaiInput(estimatedAt));
  const [expiry, setExpiry] = useState(toShanghaiInput(subscriptionEndsAt));
  const [plan, setPlan] = useState(planName);
  const [note, setNote] = useState(instructions);
  const [working, setWorking] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [error, setError] = useState("");
  const busy = working || refreshing;

  async function save(action: "estimate" | "publish") {
    if (!ready || busy) return;
    setWorking(true);
    setError("");
    try {
      const input = action === "estimate"
        ? { action, version, estimatedAt: fromShanghaiInput(estimate) }
        : { action, version, planName: plan, subscriptionEndsAt: fromShanghaiInput(expiry), instructions: note };
      const response = await fetch("/api/admin/orders/" + encodeURIComponent(orderId) + "/delivery", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(12_000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || t.common.requestFailed);
        return;
      }
      refresh(() => router.refresh());
    } catch {
      setError(t.common.requestFailed);
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="card stack form-card" aria-labelledby="admin-delivery-title" aria-busy={busy}>
      <h2 id="admin-delivery-title">{t.delivery.manage}</h2>
      <p className="muted">{t.delivery.timeZone}</p>
      {!published && (
        <form method="post" className="stack" onSubmit={(event) => { event.preventDefault(); void save("estimate"); }}>
          <div>
            <label className="label" htmlFor="estimated-delivery">{t.delivery.estimate}</label>
            <input id="estimated-delivery" className="input" type="datetime-local" required value={estimate} onChange={(event) => setEstimate(event.target.value)} />
          </div>
          <button type="submit" className="btn btn-secondary" disabled={!ready || busy}>{t.delivery.saveEstimate}</button>
        </form>
      )}
      <form method="post" className="stack" onSubmit={(event) => { event.preventDefault(); void save("publish"); }}>
        <div>
          <label className="label" htmlFor="delivery-plan">{t.delivery.plan}</label>
          <input id="delivery-plan" className="input" required maxLength={120} value={plan} onChange={(event) => setPlan(event.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="delivery-expiry">{t.delivery.subscriptionEndsAt}</label>
          <input id="delivery-expiry" className="input" type="datetime-local" required={requiresExpiry} value={expiry} onChange={(event) => setExpiry(event.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="delivery-instructions">{t.delivery.instructions}</label>
          <p className="muted" id="delivery-instructions-hint">{t.delivery.instructionsHint}</p>
          <textarea id="delivery-instructions" className="textarea" aria-describedby="delivery-instructions-hint" required maxLength={1500} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={!ready || busy}>{busy ? t.common.loading : t.delivery.publish}</button>
      </form>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
    </section>
  );
}

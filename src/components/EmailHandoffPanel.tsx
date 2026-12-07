"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { EmailHandoffView } from "@/lib/email-handoff";
import { useDict } from "./LocaleProvider";

export function EmailHandoffPanel({ orderId, initial }: { orderId: string; initial: EmailHandoffView }) {
  const t = useDict();
  const text = t.delivery.emailHandoff;
  const router = useRouter();
  const [handoff, setHandoff] = useState(initial);
  const polling = ["PREPARING", "VERIFYING", "SWITCHING", "DELIVERED"].includes(handoff.status);

  useEffect(() => {
    if (!polling) return;
    let active = true;
    let pending = false;
    const timer = window.setInterval(async () => {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/email-handoff`, {
          cache: "no-store",
          signal: AbortSignal.timeout(8_000),
        });
        if (response.ok) {
          const current: EmailHandoffView = await response.json();
          if (active) {
            setHandoff(current);
            if (current.status === "COMPLETED") router.refresh();
          }
        }
      } catch {
        // A temporary request error leaves the displayed receipt in place.
      } finally {
        pending = false;
      }
    }, 3_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [orderId, polling, router]);

  return (
    <section className="card stack order-delivery" aria-labelledby="email-handoff-title">
      <h2 id="email-handoff-title">{text.title}</h2>
      <p className={handoff.status === "ATTENTION" ? "alert alert-warn" : "muted"} role="status">
        {text.status[handoff.status]}
      </p>
      <dl className="delivery-details">
        <div><dt>{text.recipient}</dt><dd>{handoff.recipient}</dd></div>
        {handoff.loginEmail && <div><dt>{text.loginEmail}</dt><dd>{handoff.loginEmail}</dd></div>}
      </dl>
      {handoff.loginEmail && (
        <a href="https://claude.ai/" className="text-link" target="_blank" rel="noopener noreferrer">{text.openClaude}</a>
      )}
    </section>
  );
}

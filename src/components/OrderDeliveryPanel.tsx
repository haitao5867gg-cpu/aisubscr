import type { OrderDelivery } from "@prisma/client";
import type { Dict, Locale } from "@/i18n";
import { formatShanghai } from "@/lib/admin-stats";
import { DeliveryActions } from "./DeliveryActions";

export function OrderDeliveryPanel({ orderId, status, demo, delivery, t, locale }: {
  orderId: string;
  status: string;
  demo: boolean;
  delivery: OrderDelivery | null;
  t: Dict;
  locale: Locale;
}) {
  if (status !== "PAID" && (status !== "COMPLETED" || !delivery?.publishedAt)) return null;
  const published = Boolean(delivery?.publishedAt);
  const expired = status === "PAID" && delivery?.subscriptionEndsAt && delivery.subscriptionEndsAt <= new Date();

  return (
    <section className="card stack order-delivery" aria-labelledby="delivery-title">
      <h2 id="delivery-title">
        {delivery?.confirmedAt ? t.delivery.confirmed : expired ? t.delivery.expired : published ? t.delivery.waitingReview : t.delivery.waitingDelivery}
      </h2>
      {demo && <p className="muted">{t.delivery.demoHint}</p>}
      {!published ? (
        <>
          <div className="money-row">
            <span>{t.delivery.estimate}</span>
            <strong>{delivery?.estimatedAt ? formatShanghai(delivery.estimatedAt, locale) : t.delivery.estimatePending}</strong>
          </div>
          {demo && <DeliveryActions orderId={orderId} mode="demo" version={delivery?.version ?? 0} demo />}
        </>
      ) : delivery && (
        <>
          <dl className="delivery-details">
            {delivery.planName && <div><dt>{t.delivery.plan}</dt><dd>{delivery.planName}</dd></div>}
            {delivery.subscriptionEndsAt && <div><dt>{t.delivery.subscriptionEndsAt}</dt><dd>{formatShanghai(delivery.subscriptionEndsAt, locale)}</dd></div>}
            {delivery.publishedAt && <div><dt>{t.delivery.deliveredAt}</dt><dd>{formatShanghai(delivery.publishedAt, locale)}</dd></div>}
            {delivery.confirmedAt && <div><dt>{t.delivery.confirmedAt}</dt><dd>{formatShanghai(delivery.confirmedAt, locale)}</dd></div>}
          </dl>
          {delivery.instructions && (
            <div>
              <strong>{t.delivery.instructions}</strong>
              <p className="delivery-instructions">{delivery.instructions}</p>
            </div>
          )}
          {status === "PAID" && !expired && (
            <DeliveryActions key={delivery.version} orderId={orderId} mode="confirm" version={delivery.version} demo={demo} />
          )}
        </>
      )}
      {(delivery?.estimatedAt || published) && <p className="muted">{t.delivery.timeZone}</p>}
      <a className="text-link delivery-help" href="#order-support">{t.delivery.help}</a>
    </section>
  );
}

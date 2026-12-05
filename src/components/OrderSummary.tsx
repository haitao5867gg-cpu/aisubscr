import { formatRmb } from "@/lib/money";
import { paymentMethodLabel } from "@/lib/payment-label";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { OfferDetails } from "./OfferDetails";
import type { OfferTerms } from "@/lib/offer-terms";
import { StatusBadge } from "./StatusBadge";

export async function OrderSummary({
  orderNo,
  status,
  totalCents,
  subtotalCents,
  discountCents = 0,
  couponCode,
  paymentMethod,
  paymentProvider,
  salesMode,
  isRenewal,
  renewalDay,
  items,
}: {
  orderNo: string;
  status: string;
  totalCents: number;
  subtotalCents?: number;
  discountCents?: number;
  couponCode?: string | null;
  paymentMethod?: string | null;
  paymentProvider?: string | null;
  salesMode?: string;
  isRenewal?: boolean;
  renewalDay?: string | null;
  items: (Partial<OfferTerms> & {
    id: string;
    productName: string;
    quantity: number;
    unitPriceCents: number;
    isSubscription: boolean;
    usesAccountStock?: boolean;
  })[];
}) {
  const zh = getDict(await getLocale());
  return (
    <aside className="card summary-card stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>{zh.shop.summary}</strong>
        <StatusBadge status={status} />
      </div>
      <div className="muted" style={{ fontSize: "0.85rem" }}>
        {orderNo}
        {isRenewal ? ` · ${zh.shop.renewalTag}` : ""}
      </div>
      {items.map((item) => (
        <div key={item.id}>
          <div className="money-row">
            <span>
              {item.productName} × {item.quantity}
              {item.isSubscription && !item.usesAccountStock ? ` · ${zh.shop.renewIncluded}` : ""}
            </span>
            <strong>{formatRmb(item.unitPriceCents * item.quantity)}</strong>
          </div>
          <OfferDetails terms={item} t={zh} />
        </div>
      ))}
      {discountCents > 0 && (
        <>
          <div className="money-row">
            <span className="muted">{zh.order.subtotal}</span>
            <span>{formatRmb(subtotalCents ?? totalCents + discountCents)}</span>
          </div>
          <div className="money-row">
            <span className="muted">
              {zh.order.discount}
              {couponCode ? ` · ${couponCode}` : ""}
            </span>
            <strong>-{formatRmb(discountCents)}</strong>
          </div>
        </>
      )}
      <div className="money-row" style={{ borderTop: "1px solid var(--border-soft)", paddingTop: "0.75rem" }}>
        <span className="muted">{zh.shop.payable}</span>
        <strong className="plan-price" style={{ fontSize: "1.45rem" }}>
          {formatRmb(totalCents)}
        </strong>
      </div>
      <div className="money-row">
        <span className="muted">{zh.shop.payMethod}</span>
        <span>
          {paymentMethodLabel(paymentMethod, {
            wechat: zh.payment.wechat,
            alipay: zh.payment.alipay,
            mock: zh.payment.mock,
          })}
          {(salesMode === "DEMO" || paymentProvider === "MOCK") && (
            <>
              {" "}
              <span className="badge badge-mock">{zh.common.mockPay}</span>
            </>
          )}
        </span>
      </div>
      {renewalDay && (
        <div className="money-row">
          <span className="muted">{zh.shop.nextRenewal}</span>
          <span>{renewalDay}</span>
        </div>
      )}
    </aside>
  );
}

import type { Dict } from "@/i18n";
import type { OfferTerms } from "@/lib/offer-terms";

export function OfferDetails({ terms, t }: { terms: Partial<OfferTerms>; t: Dict }) {
  if (!terms.accessDays && !terms.deliveryMinutes && !terms.supportTerms) return null;
  return (
    <dl className="offer-details">
      {terms.accessDays && <div><dt>{t.offer.access}</dt><dd>{t.offer.days.replace("{n}", String(terms.accessDays))}</dd></div>}
      {terms.deliveryMinutes && <div><dt>{t.offer.delivery}</dt><dd>{t.offer.withinMinutes.replace("{n}", String(terms.deliveryMinutes))}</dd></div>}
      {terms.supportTerms && <div><dt>{t.offer.support}</dt><dd>{terms.supportTerms}</dd></div>}
    </dl>
  );
}

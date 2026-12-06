import { createHash } from "node:crypto";
import { isStaging } from "./site";

export type OfferTerms = {
  accessDays: number | null;
  deliveryMinutes: number | null;
  supportTerms: string | null;
};

export function offerTerms(fields: Partial<OfferTerms>): OfferTerms {
  return {
    accessDays: fields.accessDays ?? null,
    deliveryMinutes: fields.deliveryMinutes ?? null,
    supportTerms: fields.supportTerms ?? null,
  };
}

export function offerVersion(product: Partial<OfferTerms> & { usesAccountStock: boolean }) {
  const terms = offerTerms(product);
  if (!product.usesAccountStock && !terms.accessDays && !terms.deliveryMinutes && !terms.supportTerms) return undefined;
  return createHash("sha256").update(JSON.stringify({ accountStock: product.usesAccountStock, ...terms })).digest("hex");
}

export function completeAccountOffer(product: OfferTerms & { usesAccountStock: boolean }) {
  return product.usesAccountStock && Boolean(product.accessDays && product.deliveryMinutes && product.supportTerms?.trim());
}

/** Product eligibility is separate from whether payment is currently open. */
export function checkoutOfferAllowed(
  product: OfferTerms & { usesAccountStock: boolean },
  mode: "DEMO" | "LIVE" | "CLOSED",
) {
  if (mode === "LIVE") return completeAccountOffer(product);
  return mode !== "DEMO" || !product.usesAccountStock || isStaging();
}

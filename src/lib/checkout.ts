type PricedItem = {
  productId: string;
  quantity: number;
  unitPriceCents: number;
  offerVersion?: string;
};

export type CheckoutLine = PricedItem & {
  productName: string;
  isSubscription: boolean;
  usesAccountStock?: boolean;
  accessDays?: number | null;
  deliveryMinutes?: number | null;
  supportTerms?: string | null;
};

export type CheckoutQuote = {
  cartKey: string;
  totalCents: number;
};

export function checkoutCartKey(items: PricedItem[]) {
  return JSON.stringify(
    [...items]
      .sort((left, right) => left.productId < right.productId ? -1 : left.productId > right.productId ? 1 : 0)
      .map(({ productId, quantity, unitPriceCents, offerVersion }) =>
        offerVersion ? [productId, quantity, unitPriceCents, offerVersion] : [productId, quantity, unitPriceCents],
      ),
  );
}

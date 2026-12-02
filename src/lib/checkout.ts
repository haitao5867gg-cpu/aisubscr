type PricedItem = {
  productId: string;
  quantity: number;
  unitPriceCents: number;
};

export type CheckoutLine = PricedItem & { productName: string; isSubscription: boolean };

export type CheckoutQuote = {
  cartKey: string;
  totalCents: number;
};

export function checkoutCartKey(items: PricedItem[]) {
  return JSON.stringify(
    [...items]
      .sort((left, right) => left.productId < right.productId ? -1 : left.productId > right.productId ? 1 : 0)
      .map(({ productId, quantity, unitPriceCents }) => [productId, quantity, unitPriceCents]),
  );
}

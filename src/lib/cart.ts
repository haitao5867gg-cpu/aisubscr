import { accountStockForProducts } from "./account-stock";
import type { CheckoutLine } from "./checkout";
import { prisma } from "./db";
import { checkoutOfferAllowed, offerTerms, offerVersion } from "./offer-terms";
import { salesMode } from "./payments";

export async function readCart(cart: { productId: string; quantity: number }[]) {
  const products = cart.length
    ? await prisma.product.findMany({
      where: { id: { in: cart.map((item) => item.productId) }, active: true },
    })
    : [];
  const mode = salesMode();
  const offers = products.filter((product) => checkoutOfferAllowed(product, mode));
  const ready = await accountStockForProducts(offers);
  const productMap = new Map(ready.map((product) => [product.id, product]));
  const items = cart.flatMap(({ productId, quantity }) => {
    const product = productMap.get(productId);
    return product ? [{ product, quantity, lineCents: product.priceCents * quantity }] : [];
  });
  const lines: CheckoutLine[] = items.map(({ product, quantity }) => ({
    productId: product.id,
    productName: product.name,
    quantity,
    unitPriceCents: product.priceCents,
    isSubscription: product.isSubscription,
    usesAccountStock: product.usesAccountStock,
    offerVersion: offerVersion(product),
    ...offerTerms(product),
  }));
  return { items, lines, totalCents: items.reduce((sum, item) => sum + item.lineCents, 0) };
}

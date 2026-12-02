import type { CheckoutLine } from "./checkout";
import { prisma } from "./db";

export async function readCart(cart: { productId: string; quantity: number }[]) {
  const products = cart.length
    ? await prisma.product.findMany({
      where: { id: { in: cart.map((item) => item.productId) }, active: true },
    })
    : [];
  const productMap = new Map(products.map((product) => [product.id, product]));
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
  }));
  return { items, lines, totalCents: items.reduce((sum, item) => sum + item.lineCents, 0) };
}

import { reserveAccountStock } from "./account-stock";
import { writeAudit } from "./audit";
import { lineQuantity, MAX_LINE_QUANTITY } from "./catalog";
import { checkoutCartKey, type CheckoutQuote } from "./checkout";
import { reserveCoupon } from "./coupons";
import { prisma } from "./db";
import { emailHandoffScope } from "./email-handoff-config";
import { orderExpiresAt, resolveExpireMinutes } from "./order-expiry";
import { checkoutOfferAllowed, offerTerms, offerVersion } from "./offer-terms";
import { checkoutMethods, salesMode } from "./payments";

export function generateOrderNo() {
  const now = new Date();
  const pad = (n: number, l = 2) => String(n).padStart(l, "0");
  const ts =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const rand = Math.floor(Math.random() * 9000 + 1000);
  return `AS${ts}${rand}`;
}

export async function createOrderFromItems(
  userId: string,
  items: { productId: string; quantity: number }[],
  opts?: { isRenewal?: boolean; parentOrderId?: string; couponCode?: string | null; expected?: CheckoutQuote },
) {
  const mode = salesMode();
  if (mode === "CLOSED" || !checkoutMethods().length) throw new Error("CHECKOUT_PAUSED");
  if (!items.length) throw new Error("EMPTY_CART");

  const merged = new Map<string, number>();
  for (const item of items) {
    const productId = typeof item?.productId === "string" ? item.productId.trim() : "";
    const qty = lineQuantity(item?.quantity);
    if (!productId || productId.length > 80 || qty === null) throw new Error("INVALID_ITEMS");
    const next = (merged.get(productId) ?? 0) + qty;
    if (next > MAX_LINE_QUANTITY) throw new Error("INVALID_ITEMS");
    merged.set(productId, next);
  }
  const ids = [...merged.keys()];
  const couponCode = opts?.couponCode?.trim() ?? "";

  return prisma.$transaction(async (tx) => {
    const products = await tx.product.findMany({
      where: { id: { in: ids }, active: true },
    });
    if (products.length !== ids.length) throw new Error("PRODUCT_NOT_FOUND");

    const productMap = new Map(products.map((product) => [product.id, product]));
    let subtotalCents = 0;
    const orderItems = ids.map((id) => {
      const product = productMap.get(id)!;
      const quantity = merged.get(id)!;
      if (!checkoutOfferAllowed(product, mode)) {
        throw new Error(mode === "LIVE" ? "OFFER_INCOMPLETE" : "CHECKOUT_PAUSED");
      }
      if (!product.usesAccountStock && product.stock !== null && product.stock < quantity) throw new Error("OUT_OF_STOCK");
      subtotalCents += product.priceCents * quantity;
      return {
        productId: product.id,
        productName: product.name,
        unitPriceCents: product.priceCents,
        quantity,
        stockReserved: !product.usesAccountStock && product.stock !== null,
        isSubscription: product.isSubscription,
        usesAccountStock: product.usesAccountStock,
        ...offerTerms(product),
      };
    });

    if (opts?.expected && checkoutCartKey(orderItems.map((item) => ({ ...item, offerVersion: offerVersion(item) }))) !== opts.expected.cartKey) {
      throw new Error("CHECKOUT_CHANGED");
    }

    for (const item of orderItems) {
      if (!item.stockReserved) continue;
      const updated = await tx.product.updateMany({
        where: { id: item.productId, active: true, stock: { gte: item.quantity } },
        data: { stock: { decrement: item.quantity } },
      });
      if (updated.count !== 1) throw new Error("OUT_OF_STOCK");
    }

    const reserved = couponCode
      ? await reserveCoupon(tx, { code: couponCode, userId, subtotalCents })
      : null;
    const discountCents = reserved?.discountCents ?? 0;
    const totalCents = subtotalCents - discountCents;
    if (opts?.expected && totalCents !== opts.expected.totalCents) throw new Error("CHECKOUT_CHANGED");
    const settings = await tx.siteSetting.findUnique({
      where: { id: "default" },
      select: { orderExpireMinutes: true },
    });
    const expiresAt = orderExpiresAt(resolveExpireMinutes(settings?.orderExpireMinutes));

    const order = await tx.order.create({
      data: {
        orderNo: generateOrderNo(),
        userId,
        subtotalCents,
        discountCents,
        totalCents,
        couponCode: reserved?.code ?? null,
        couponId: reserved?.couponId ?? null,
        expiresAt,
        status: "PENDING",
        salesMode: mode,
        isRenewal: opts?.isRenewal ?? false,
        parentOrderId: opts?.parentOrderId,
        items: { create: orderItems },
        delivery: { create: {} },
      },
      include: { items: true },
    });

    const reservedAt = new Date();
    const pilot = emailHandoffScope();
    let excludedAccountId = pilot?.accountId;
    if (pilot && mode === "DEMO" && order.items.length === 1 && order.items[0].usesAccountStock && order.items[0].quantity === 1) {
      const buyer = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (buyer?.email.toLowerCase() === pilot.buyer) excludedAccountId = undefined;
    }
    for (const line of order.items) {
      if (line.usesAccountStock) await reserveAccountStock(tx, line, reservedAt, excludedAccountId);
    }

    if (reserved) {
      await tx.couponRedemption.create({
        data: {
          couponId: reserved.couponId,
          orderId: order.id,
          userId,
          discountCents,
        },
      });
      const actor = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (actor) {
        await writeAudit(tx, {
          actorId: userId,
          actorEmail: actor.email,
          action: "coupon.redeem",
          targetType: "coupon",
          targetId: reserved.couponId,
          note: order.orderNo,
          after: { code: reserved.code, discountCents, orderId: order.id },
        });
      }
    }

    return order;
  });
}

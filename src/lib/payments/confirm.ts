import { Prisma } from "@prisma/client";
import { recordPaid } from "../analytics";
import { prisma } from "../db";
import { deliverAdminPaidOrder, deliverOrderPaid, lowStockAfterPayment, type LowStockLine } from "../mail/notices";
import { expireOrderIfDue } from "../order-expiry";
import { logApiError } from "../server-log";
import { isStaging } from "../site";

const PAYABLE = ["PENDING", "PAYING"] as const;
const SETTLED = ["PAID", "COMPLETED", "REFUNDING", "REFUNDED"] as const;

export type ConfirmPaymentInput = {
  orderId?: string;
  orderNo: string;
  provider: string;
  providerEventId: string;
  amountCents: number;
  method: string | null;
  success: boolean;
};

export type ConfirmPaymentResult =
  | { ok: true; orderId: string; status: string; applied: boolean; duplicate: boolean }
  | { ok: false; reason: "NOT_FOUND" | "AMOUNT" | "NOT_SUCCESS" | "STATE" };

function matchesPaymentOrder(
  order: { id: string; salesMode: string; paymentProvider: string | null; paymentMethod: string | null },
  input: ConfirmPaymentInput,
) {
  if (input.provider === "XIAODOU") {
    return isStaging() && order.salesMode === "DEMO" && order.paymentProvider === "XIAODOU" &&
      (order.paymentMethod === "ALIPAY" || order.paymentMethod === "WECHAT") &&
      order.id === input.orderId && (input.method === null || order.paymentMethod === input.method);
  }
  if (order.salesMode === "LIVE") return input.provider !== "MOCK" && order.paymentProvider === input.provider;
  return input.provider === "MOCK" && (!order.paymentProvider || order.paymentProvider === "MOCK");
}

/**
 * Apply a verified payment notice once.
 * The unique (provider, providerEventId) row makes retries a no-op.
 * A second successful event for an order that is already paid does not
 * change the order again.
 */
async function notifyPaid(orderId: string) {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { user: { select: { email: true } }, items: { select: { productName: true, quantity: true } } },
    });
    if (!order) return;
    await deliverOrderPaid({
      to: order.user.email,
      orderNo: order.orderNo,
      totalCents: order.totalCents,
      items: order.items,
    });
    let lowStock: LowStockLine[] = [];
    try {
      lowStock = await lowStockAfterPayment(order.id);
    } catch (error) {
      logApiError({ requestId: "order-paid", route: "mail:admin-low-stock", status: 500, error });
    }
    await deliverAdminPaidOrder({
      email: order.user.email,
      orderNo: order.orderNo,
      totalCents: order.totalCents,
      lowStock,
    });
    await recordPaid(order.id);
  } catch (error) {
    logApiError({ requestId: "order-paid", route: "mail:order-paid", status: 500, error });
  }
}

export async function confirmOrderPayment(input: ConfirmPaymentInput): Promise<ConfirmPaymentResult> {
  let result: ConfirmPaymentResult;
  try {
    result = await prisma.$transaction(async (tx) => {
      const existing = await tx.paymentNotice.findUnique({
        where: {
          provider_providerEventId: {
            provider: input.provider,
            providerEventId: input.providerEventId,
          },
        },
      });
      if (existing) {
        if (existing.orderNo !== input.orderNo || existing.amountCents !== input.amountCents || existing.outcome === "REJECTED") {
          return { ok: false, reason: "STATE" };
        }
        const order = await tx.order.findUnique({ where: { orderNo: input.orderNo } });
        if (!order) return { ok: false, reason: "NOT_FOUND" };
        if (!matchesPaymentOrder(order, input)) return { ok: false, reason: "STATE" };
        return { ok: true, orderId: order.id, status: order.status, applied: false, duplicate: true };
      }

      const order = await tx.order.findUnique({ where: { orderNo: input.orderNo } });
      if (!order) return { ok: false, reason: "NOT_FOUND" };
      if (!matchesPaymentOrder(order, input)) return { ok: false, reason: "STATE" };

      const notice = {
        provider: input.provider,
        providerEventId: input.providerEventId,
        orderNo: input.orderNo,
        amountCents: input.amountCents,
      };

      if (order.totalCents !== input.amountCents) {
        await tx.paymentNotice.create({ data: { ...notice, outcome: "REJECTED" } });
        return { ok: false, reason: "AMOUNT" };
      }
      if (!input.success) {
        await tx.paymentNotice.create({ data: { ...notice, outcome: "REJECTED" } });
        return { ok: false, reason: "NOT_SUCCESS" };
      }
      if ((SETTLED as readonly string[]).includes(order.status)) {
        await tx.paymentNotice.create({ data: { ...notice, outcome: "DUPLICATE" } });
        return { ok: true, orderId: order.id, status: order.status, applied: false, duplicate: true };
      }
      if (await expireOrderIfDue(tx, order)) {
        await tx.paymentNotice.create({ data: { ...notice, outcome: "REJECTED" } });
        return { ok: false, reason: "STATE" };
      }
      if (!(PAYABLE as readonly string[]).includes(order.status)) {
        await tx.paymentNotice.create({ data: { ...notice, outcome: "REJECTED" } });
        return { ok: false, reason: "STATE" };
      }

      const paidAt = new Date();
      const updated = await tx.order.updateMany({
        where: { id: order.id, status: { in: [...PAYABLE] } },
        data: {
          status: "PAID",
          paidAt,
          paymentMethod: input.provider === "XIAODOU" ? order.paymentMethod : input.method,
          paymentProvider: input.provider,
        },
      });
      await tx.paymentNotice.create({
        data: { ...notice, outcome: updated.count === 1 ? "APPLIED" : "DUPLICATE" },
      });
      if (updated.count === 1) {
        const terms = await tx.orderItem.aggregate({ where: { orderId: order.id }, _max: { deliveryMinutes: true } });
        if (terms._max.deliveryMinutes) {
          await tx.orderDelivery.updateMany({
            where: { orderId: order.id, estimatedAt: null },
            data: { estimatedAt: new Date(paidAt.getTime() + terms._max.deliveryMinutes * 60_000) },
          });
        }
      }
      const fresh = await tx.order.findUnique({ where: { id: order.id } });
      return {
        ok: true,
        orderId: order.id,
        status: fresh?.status ?? order.status,
        applied: updated.count === 1,
        duplicate: updated.count !== 1,
      };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await prisma.paymentNotice.findUnique({
        where: { provider_providerEventId: { provider: input.provider, providerEventId: input.providerEventId } },
      });
      if (!existing) throw error;
      if (existing.orderNo !== input.orderNo || existing.amountCents !== input.amountCents || existing.outcome === "REJECTED") {
        return { ok: false, reason: "STATE" };
      }
      const order = await prisma.order.findUnique({ where: { orderNo: input.orderNo } });
      if (!order) return { ok: false, reason: "NOT_FOUND" };
      if (!matchesPaymentOrder(order, input)) return { ok: false, reason: "STATE" };
      return { ok: true, orderId: order.id, status: order.status, applied: false, duplicate: true };
    }
    throw error;
  }
  if (result.ok && result.applied) await notifyPaid(result.orderId);
  return result;
}

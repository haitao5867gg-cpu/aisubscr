import { prisma } from "../db";

/** Only an unpaid order can start a live payment. A demo payment can be retried safely. */
export function claimPayableOrder(
  orderId: string,
  data: { paymentMethod: string; paymentProvider: string },
) {
  return prisma.order.updateMany({
    where: {
      id: orderId,
      OR: data.paymentProvider === "MOCK"
        ? [{ status: "PENDING" }, { status: "PAYING", OR: [{ paymentProvider: "MOCK" }, { paymentProvider: null }] }]
        : [{ status: "PENDING" }],
    },
    data: { ...data, status: "PAYING" },
  });
}

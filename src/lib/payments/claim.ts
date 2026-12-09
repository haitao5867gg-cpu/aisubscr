import type { Prisma } from "@prisma/client";
import { prisma } from "../db";

/** Sandbox retries keep the same channel and merchant order number. */
export function claimPayableOrder(
  orderId: string,
  data: { paymentMethod: string; paymentProvider: string },
) {
  const payable: Prisma.OrderWhereInput[] = [{ status: "PENDING" }];
  if (data.paymentProvider === "MOCK") {
    payable.push({ status: "PAYING", OR: [{ paymentProvider: "MOCK" }, { paymentProvider: null }] });
  }
  if (data.paymentProvider === "XIAODOU") {
    payable.push({ status: "PAYING", ...data });
  }
  return prisma.order.updateMany({
    where: {
      id: orderId,
      OR: payable,
    },
    data: { ...data, status: "PAYING" },
  });
}

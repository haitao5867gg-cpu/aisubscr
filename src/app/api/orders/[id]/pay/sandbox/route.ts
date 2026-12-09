import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { prisma } from "@/lib/db";
import { expireOrderIfDue } from "@/lib/order-expiry";
import { getProviderByName } from "@/lib/payments";
import { confirmOrderPayment } from "@/lib/payments/confirm";
import { checkXiaodouSandboxOrder, isXiaodouMethod } from "@/lib/payments/xiaodou";
import { XiaodouRequestError } from "@/lib/payments/xiaodou-api";
import { logApiError } from "@/lib/server-log";
import { getSession } from "@/lib/session";

const schema = z.object({ action: z.enum(["CHECK", "PAY_SUCCESS", "PAY_FAILED"]) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!getProviderByName("XIAODOU")) return new NextResponse(null, { status: 404 });

  const t = getDict(await getLocale());
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    return NextResponse.json({ error: t.auth.loginFailed }, { status: 401 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t.payment.payFailed }, { status: 400 });

  const { id } = await params;
  const order = await prisma.order.findFirst({ where: { id, userId: session.userId, salesMode: "DEMO" } });
  if (!order) return new NextResponse(null, { status: 404 });
  const { action } = parsed.data;
  if (action === "CHECK" && order.status === "PENDING" && order.paymentProvider === null) {
    return NextResponse.json({ state: "START" });
  }
  if (order.paymentProvider !== "XIAODOU" || !isXiaodouMethod(order.paymentMethod)) {
    return new NextResponse(null, { status: 404 });
  }
  if (order.status !== "PAYING" || (order.expiresAt && order.expiresAt <= new Date())) {
    await prisma.$transaction((tx) => expireOrderIfDue(tx, order));
    return NextResponse.json({ state: "ORDER_UPDATED", paid: ["PAID", "COMPLETED"].includes(order.status) });
  }

  try {
    const result = await checkXiaodouSandboxOrder(order, action);
    if (result.state !== "SUCCEEDED") return NextResponse.json(result);
    const confirmed = await confirmOrderPayment({
      orderId: order.id,
      orderNo: order.orderNo,
      amountCents: order.totalCents,
      method: order.paymentMethod,
      provider: "XIAODOU",
      providerEventId: `snapshot:${order.orderNo}`,
      success: true,
    });
    if (!confirmed.ok) return NextResponse.json({ error: t.payment.payFailed }, { status: 409 });
    return NextResponse.json({ state: "ORDER_UPDATED", paid: ["PAID", "COMPLETED"].includes(confirmed.status) });
  } catch (error) {
    if (!(error instanceof XiaodouRequestError)) throw error;
    logApiError({ requestId: error.requestId, route: "xiaodou:sandbox-payment", status: error.status, error });
    return NextResponse.json({ error: t.payment.statusUnavailable }, { status: 503 });
  }
}

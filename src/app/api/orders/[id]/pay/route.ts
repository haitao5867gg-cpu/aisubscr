import { isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { prisma } from "@/lib/db";
import { expireOrderIfDue } from "@/lib/order-expiry";
import { paymentMethodsForOrder, getPaymentProvider, PaymentProviderNotReadyError } from "@/lib/payments";
import { claimPayableOrder } from "@/lib/payments/claim";
import { getSession } from "@/lib/session";
import { siteUrl } from "@/lib/site";
import { clientIp } from "@/lib/client-ip";
import { logApiError } from "@/lib/server-log";
import { XiaodouRequestError } from "@/lib/payments/xiaodou-api";

const schema = z.object({
  method: z.enum(["WECHAT", "ALIPAY", "MOCK"]),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = getDict(await getLocale());
  const { id } = await params;
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    return NextResponse.json({ error: t.auth.loginFailed }, { status: 401 });
  }
  const order = await prisma.order.findFirst({ where: { id, userId: session.userId } });
  if (!order) return NextResponse.json({ error: t.shop.productMissing }, { status: 404 });
  if (order.expiresAt && order.expiresAt <= new Date() && (order.status === "PENDING" || order.status === "PAYING")) {
    await prisma.$transaction((tx) => expireOrderIfDue(tx, order));
    return NextResponse.json({ error: t.order.expiredPay }, { status: 400 });
  }
  if (order.status !== "PENDING" && order.status !== "PAYING") {
    return NextResponse.json({ error: t.payment.payFailed }, { status: 400 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t.payment.payFailed }, { status: 400 });
  const method = parsed.data.method;
  const methods = paymentMethodsForOrder(order);
  const provider = getPaymentProvider(method);
  if (!provider || (!methods.includes(method) && !(provider.name === "MOCK" && methods.includes("MOCK")))) {
    return NextResponse.json({ error: t.payment.notReady }, { status: 503 });
  }
  const payerClientIp = provider.name === "XIAODOU" ? clientIp(req.headers) : undefined;
  if (payerClientIp !== undefined && !isIP(payerClientIp)) {
    return NextResponse.json({ error: t.payment.sandboxIp }, { status: 422 });
  }
  const paymentDetails = { paymentMethod: method, paymentProvider: provider.name };
  const moved = await claimPayableOrder(order.id, paymentDetails);
  if (moved.count !== 1) {
    return NextResponse.json({ error: t.payment.checkStatus }, { status: 409 });
  }
  try {
    const result = await provider.createPayment({
      orderId: order.id,
      orderNo: order.orderNo,
      amountCents: order.totalCents,
      method,
      returnUrl: `${siteUrl()}/orders/${order.id}`,
      notifyUrl: `${siteUrl()}/api/payments/notify/${provider.name.toLowerCase()}`,
      payerClientIp,
    });
    return NextResponse.json({ payment: result });
  } catch (error) {
    if (error instanceof PaymentProviderNotReadyError) {
      // Keep a sandbox claim pinned to its channel because another retry may have reached the gateway.
      if (provider.name !== "XIAODOU") {
        await prisma.order.updateMany({
          where: { id, status: "PAYING", ...paymentDetails },
          data: { status: "PENDING", paymentMethod: null, paymentProvider: null },
        });
      }
      return NextResponse.json({ error: t.payment.notReady }, { status: 501 });
    }
    if (error instanceof XiaodouRequestError) {
      logApiError({ requestId: error.requestId, route: "xiaodou:create-payment", status: error.status, error });
      return NextResponse.json({ error: t.payment.statusUnavailable }, { status: 503 });
    }
    throw error;
  }
}

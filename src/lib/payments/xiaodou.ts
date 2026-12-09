import { isIP } from "node:net";
import { z } from "zod";
import { PaymentProviderNotReadyError, type PaymentMethod, type PaymentProvider } from "./types";
import { XiaodouRequestError, verifyXiaodouEvent, xiaodouRequest, xiaodouSandboxConfig } from "./xiaodou-api";

const OUT_TRADE_NO = /^[A-Za-z0-9_-]{6,64}$/;
const channels = { ALIPAY: "ALIPAY_H5", WECHAT: "WECHAT_H5" } as const;
const positiveFen = z.number().int().positive();
const snapshot = z.object({
  openOrderId: z.string().min(1),
  outTradeNo: z.string(),
  status: z.enum(["CREATED", "PAYING", "UNKNOWN", "SUCCEEDED", "FAILED", "CLOSED"]),
  channel: z.enum(["ALIPAY_H5", "WECHAT_H5"]),
  amountFen: positiveFen,
  currency: z.literal("CNY"),
  attach: z.string(),
  nextAction: z.literal("CREATE_ATTEMPT").optional().nullable(),
});
const event = z.object({
  appId: z.string(),
  eventId: z.string(),
  eventType: z.enum(["PAYMENT_SUCCEEDED", "PAYMENT_CLOSED", "PAYMENT_FAILED", "REFUND_SUCCEEDED", "REFUND_FAILED"]),
  outTradeNo: z.string().regex(OUT_TRADE_NO),
  outRefundNo: z.string().nullable(),
  status: z.string(),
  eventAmountFen: z.number().int().nonnegative(),
  grossAmountFen: positiveFen,
  attach: z.string().min(1),
});

export function isXiaodouMethod(method: string | null): method is Exclude<PaymentMethod, "MOCK"> {
  return method === "ALIPAY" || method === "WECHAT";
}

type XiaodouOrder = {
  id: string;
  orderNo: string;
  totalCents: number;
  paymentMethod: string | null;
};

function checkSnapshot(result: Awaited<ReturnType<typeof xiaodouRequest>>, order: XiaodouOrder) {
  const parsed = snapshot.safeParse(result.data);
  if (!parsed.success || !isXiaodouMethod(order.paymentMethod) || parsed.data.channel !== channels[order.paymentMethod] ||
    parsed.data.outTradeNo !== order.orderNo || parsed.data.amountFen !== order.totalCents || parsed.data.attach !== order.id) {
    throw new XiaodouRequestError("ORDER_SNAPSHOT_MISMATCH", result.requestId, result.status, true);
  }
  return parsed.data;
}

export const xiaodouSandboxProvider: PaymentProvider = {
  name: "XIAODOU",
  supportsCheckout: true,
  isConfigured: () => xiaodouSandboxConfig() !== null,
  async createPayment(input) {
    const config = xiaodouSandboxConfig();
    if (!config || !isXiaodouMethod(input.method) || !input.payerClientIp || !isIP(input.payerClientIp) ||
      !OUT_TRADE_NO.test(input.orderNo) || !positiveFen.safeParse(input.amountCents).success) {
      throw new PaymentProviderNotReadyError("XIAODOU");
    }
    const result = await xiaodouRequest(config, "POST", "/payments", {
      outTradeNo: input.orderNo,
      channel: channels[input.method],
      amountFen: input.amountCents,
      currency: "CNY",
      subject: `测试订单 ${input.orderNo}`,
      tradeScope: "CARD_VIRTUAL",
      payerClientIp: input.payerClientIp,
      attach: input.orderId,
    });
    const created = checkSnapshot(result, {
      id: input.orderId, orderNo: input.orderNo, paymentMethod: input.method, totalCents: input.amountCents,
    });
    // The sandbox exercises the platform's simulation endpoint without opening a cashier.
    return { provider: "XIAODOU", paymentId: created.openOrderId, sandbox: true };
  },
  async verifyNotification(input) {
    const config = xiaodouSandboxConfig();
    const signed = config && input.rawBodyBytes && verifyXiaodouEvent(config, input.headers, input.rawBodyBytes);
    if (!signed) return { ok: false, reason: "invalid_signature" };

    let payload: unknown;
    try {
      payload = JSON.parse(input.rawBody);
    } catch {
      return { ok: false, reason: "invalid_body" };
    }
    const parsed = event.safeParse(payload);
    if (!parsed.success || parsed.data.appId !== config.appId ||
      parsed.data.eventId !== signed.eventId || parsed.data.eventType !== signed.eventType) {
      return { ok: false, reason: "invalid_body" };
    }

    const data = parsed.data;
    if (data.eventType !== "PAYMENT_SUCCEEDED") return { ok: true, ignored: true };
    if (data.status !== "SUCCEEDED" || data.outRefundNo !== null || data.eventAmountFen !== data.grossAmountFen) {
      return { ok: false, reason: "invalid_body" };
    }
    return {
      ok: true,
      orderId: data.attach,
      orderNo: data.outTradeNo,
      amountCents: data.grossAmountFen,
      providerEventId: data.eventId,
      providerPaymentId: data.outTradeNo,
      method: null,
      success: true,
    };
  },
};

export type SandboxAction = "CHECK" | "PAY_SUCCESS" | "PAY_FAILED";

export async function checkXiaodouSandboxOrder(order: XiaodouOrder, action: SandboxAction) {
  const config = xiaodouSandboxConfig();
  if (!config || !OUT_TRADE_NO.test(order.orderNo)) throw new PaymentProviderNotReadyError("XIAODOU");
  const endpoint = `/payments/${order.orderNo}`;
  let current;
  try {
    current = checkSnapshot(await xiaodouRequest(config, "GET", endpoint), order);
  } catch (error) {
    if (error instanceof XiaodouRequestError && error.status === 404 && error.signed) return { state: "START" } as const;
    throw error;
  }
  if (current.status === "SUCCEEDED") return { state: "SUCCEEDED" } as const;
  if (current.status === "CLOSED") return { state: "CLOSED" } as const;
  if (action === "CHECK" || current.status === "UNKNOWN") return { state: "PAYING" } as const;

  if (current.nextAction === "CREATE_ATTEMPT") {
    current = checkSnapshot(await xiaodouRequest(config, "POST", `${endpoint}/attempts`), order);
    if (current.status === "SUCCEEDED") return { state: "SUCCEEDED" } as const;
    if (current.status === "CLOSED") return { state: "CLOSED" } as const;
    if (current.status === "UNKNOWN") return { state: "PAYING" } as const;
  }
  const simulated = checkSnapshot(await xiaodouRequest(config, "POST", `${endpoint}/sandbox`, { action }), order);
  if (simulated.status === "SUCCEEDED") return { state: "SUCCEEDED" } as const;
  if (simulated.status === "CLOSED") return { state: "CLOSED" } as const;
  return { state: action === "PAY_FAILED" ? "FAILED_ATTEMPT" : "PAYING" } as const;
}

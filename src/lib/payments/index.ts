import { isStaging } from "../site";
import { alipayProvider } from "./alipay";
import { mockPaymentProvider } from "./mock";
import type { PaymentMethod, PaymentProvider, ProviderName } from "./types";
import { wechatPayProvider } from "./wechat";
import { isXiaodouMethod, xiaodouSandboxProvider } from "./xiaodou";

const byName: Record<ProviderName, PaymentProvider> = {
  MOCK: mockPaymentProvider,
  WECHAT: wechatPayProvider,
  ALIPAY: alipayProvider,
  XIAODOU: xiaodouSandboxProvider,
};

export function salesMode(): "DEMO" | "LIVE" | "CLOSED" {
  const configured = process.env.AISUBSCR_SALES_MODE?.trim().toLowerCase();
  if (!configured || configured === "demo") return "DEMO";
  if (configured === "live" && !isStaging()) return "LIVE";
  return "CLOSED";
}

export function checkoutMethods(): PaymentMethod[] {
  const mode = salesMode();
  if (mode === "DEMO") return xiaodouSandboxProvider.isConfigured() ? ["MOCK", "ALIPAY", "WECHAT"] : ["MOCK"];
  if (mode !== "LIVE") return [];

  const selected = process.env.PAYMENT_PROVIDER?.trim().toUpperCase();
  if (selected !== "WECHAT" && selected !== "ALIPAY") return [];
  const provider = byName[selected];
  return provider.supportsCheckout && provider.isConfigured() ? [selected] : [];
}

export function getPaymentProvider(method: PaymentMethod): PaymentProvider | null {
  if (salesMode() === "DEMO") {
    if (isXiaodouMethod(method) && xiaodouSandboxProvider.isConfigured()) return xiaodouSandboxProvider;
    return mockPaymentProvider;
  }
  return checkoutMethods().includes(method) ? byName[method] : null;
}

export function paymentMethodsForOrder(order: {
  salesMode: string;
  totalCents: number;
  paymentProvider: string | null;
  paymentMethod: string | null;
}): PaymentMethod[] {
  if (order.salesMode !== salesMode()) return [];
  const methods = checkoutMethods();
  if (order.paymentProvider === "XIAODOU") {
    return isXiaodouMethod(order.paymentMethod) && methods.includes(order.paymentMethod) ? [order.paymentMethod] : [];
  }
  if (order.paymentProvider === "MOCK" || (order.salesMode === "DEMO" && order.totalCents < 1)) return ["MOCK"];
  return methods;
}

export function getProviderByName(name: string): PaymentProvider | null {
  const key = name.trim().toUpperCase();
  if (key === "MOCK") return salesMode() === "DEMO" ? mockPaymentProvider : null;
  if (key === "XIAODOU") return xiaodouSandboxProvider.isConfigured() ? xiaodouSandboxProvider : null;
  if (!isStaging() && (key === "WECHAT" || key === "ALIPAY")) return byName[key];
  return null;
}

export type { PaymentMethod, PaymentProvider, ProviderName };
export { mockPaymentProvider, wechatPayProvider, alipayProvider };
export { PaymentProviderNotReadyError } from "./types";
export { setPaymentNotificationParser, setPaymentSignatureVerifier } from "./signature";

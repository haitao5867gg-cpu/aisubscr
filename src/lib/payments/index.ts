import { isStaging } from "../site";
import { alipayProvider } from "./alipay";
import { mockPaymentProvider } from "./mock";
import type { PaymentMethod, PaymentProvider, ProviderName } from "./types";
import { wechatPayProvider } from "./wechat";

const byName: Record<ProviderName, PaymentProvider> = {
  MOCK: mockPaymentProvider,
  WECHAT: wechatPayProvider,
  ALIPAY: alipayProvider,
};

export function salesMode(): "DEMO" | "LIVE" | "CLOSED" {
  const configured = process.env.AISUBSCR_SALES_MODE?.trim().toLowerCase();
  if (!configured || configured === "demo") return "DEMO";
  if (configured === "live" && !isStaging()) return "LIVE";
  return "CLOSED";
}

export function checkoutMethods(): PaymentMethod[] {
  const mode = salesMode();
  if (mode === "DEMO") return ["MOCK"];
  if (mode !== "LIVE") return [];

  const selected = process.env.PAYMENT_PROVIDER?.trim().toUpperCase();
  if (selected !== "WECHAT" && selected !== "ALIPAY") return [];
  const provider = byName[selected];
  return provider.supportsCheckout && provider.isConfigured() ? [selected] : [];
}

export function getPaymentProvider(method: PaymentMethod): PaymentProvider | null {
  if (salesMode() === "DEMO") return mockPaymentProvider;
  return checkoutMethods().includes(method) ? byName[method] : null;
}

export function paymentMethodsForOrder(mode: string): PaymentMethod[] {
  return mode === salesMode() ? checkoutMethods() : [];
}

export function getProviderByName(name: string): PaymentProvider | null {
  const key = name.trim().toUpperCase();
  if (key === "MOCK") return salesMode() === "DEMO" ? mockPaymentProvider : null;
  if (!isStaging() && (key === "WECHAT" || key === "ALIPAY")) return byName[key];
  return null;
}

export type { PaymentMethod, PaymentProvider, ProviderName };
export { mockPaymentProvider, wechatPayProvider, alipayProvider };
export { PaymentProviderNotReadyError } from "./types";
export { setPaymentNotificationParser, setPaymentSignatureVerifier } from "./signature";

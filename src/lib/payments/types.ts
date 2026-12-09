export const PAYMENT_METHODS = ["WECHAT", "ALIPAY", "MOCK"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type ProviderName = "MOCK" | "WECHAT" | "ALIPAY" | "XIAODOU";

export type CreatePaymentInput = {
  orderId: string;
  orderNo: string;
  amountCents: number;
  method: PaymentMethod;
  returnUrl: string;
  notifyUrl: string;
  payerClientIp?: string;
};

export type CreatePaymentResult = {
  provider: ProviderName;
  paymentId: string;
} & ({ sandbox: true } | { sandbox?: false; redirectUrl: string; mocked: boolean });

export type NotificationRequest = {
  rawBody: string;
  rawBodyBytes?: Uint8Array;
  headers: Headers;
  query: URLSearchParams;
};

export type VerifiedNotification =
  | {
      ok: true;
      ignored?: false;
      orderId?: string;
      orderNo: string;
      amountCents: number;
      /** Stable id for this notify. Retries must reuse it. */
      providerEventId: string;
      providerPaymentId: string;
      method: PaymentMethod | null;
      success: boolean;
    }
  | { ok: true; ignored: true }
  | { ok: false; reason: string };

/**
 * Providers can start a checkout and authenticate notifications.
 * The direct WeChat Pay and Alipay adapters are placeholders.
 */
export interface PaymentProvider {
  readonly name: ProviderName;
  readonly supportsCheckout: boolean;
  isConfigured(): boolean;
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  verifyNotification(input: NotificationRequest): Promise<VerifiedNotification>;
}

export class PaymentProviderNotReadyError extends Error {
  readonly provider: ProviderName;
  constructor(provider: ProviderName) {
    super(`${provider} is not ready`);
    this.name = "PaymentProviderNotReadyError";
    this.provider = provider;
  }
}

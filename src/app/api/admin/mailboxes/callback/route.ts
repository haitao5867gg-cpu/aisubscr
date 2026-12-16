import type { NextRequest } from "next/server";
import { withPaymentAccountAdmin } from "@/lib/payment-account-api";
import { finishConsent } from "@/lib/mail-graph";
export function GET(req: NextRequest) {
  return withPaymentAccountAdmin((actor) => finishConsent(req, actor));
}

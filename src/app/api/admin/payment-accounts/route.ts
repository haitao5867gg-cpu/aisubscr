import { NextRequest, NextResponse } from "next/server";
import { readPaymentAccountInput, withPaymentAccountAdmin } from "@/lib/payment-account-api";
import { createPaymentAccount, paymentAccountCreate } from "@/lib/payment-accounts";

export function POST(req: NextRequest) {
  return withPaymentAccountAdmin(async (actor, t) => {
    const input = await readPaymentAccountInput(req, t, paymentAccountCreate);
    if (!input.ok) return input.response;
    const id = await createPaymentAccount(input.data, actor);
    return NextResponse.json({ id }, { status: 201 });
  });
}

import { NextRequest, NextResponse } from "next/server";
import { readPaymentAccountInput, withPaymentAccountAdmin } from "@/lib/payment-account-api";
import { paymentAccountEdit, updatePaymentAccount } from "@/lib/payment-accounts";

export function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withPaymentAccountAdmin(async (actor, t) => {
    const input = await readPaymentAccountInput(req, t, paymentAccountEdit);
    if (!input.ok) return input.response;
    await updatePaymentAccount((await params).id, input.data, actor);
    return new NextResponse(null, { status: 204 });
  });
}

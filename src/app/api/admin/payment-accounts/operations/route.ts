import { NextRequest, NextResponse } from "next/server";
import { readPaymentAccountInput, withPaymentAccountAdmin } from "@/lib/payment-account-api";
import { operations, runOperation } from "@/lib/payment-accounts";
export function POST(req: NextRequest) {
  return withPaymentAccountAdmin(async (actor, t) => {
    const input = await readPaymentAccountInput(req, t, operations, 1024 * 1024);
    if (!input.ok) return input.response;
    return NextResponse.json(await runOperation(input.data, actor));
  });
}

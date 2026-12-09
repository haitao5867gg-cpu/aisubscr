import { NextRequest, NextResponse } from "next/server";
import { withPaymentAccountAdmin } from "@/lib/payment-account-api";
import { revealPaymentPassword } from "@/lib/payment-accounts";
import { sameOriginMutation } from "@/lib/request-guard";

export function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withPaymentAccountAdmin(async (actor, t) => {
    if (!sameOriginMutation(req)) return NextResponse.json({ error: t.api.forbidden }, { status: 403 });
    const password = await revealPaymentPassword((await params).id, actor);
    return NextResponse.json({ password });
  });
}

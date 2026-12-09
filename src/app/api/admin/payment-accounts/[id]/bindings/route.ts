import { NextRequest, NextResponse } from "next/server";
import { readPaymentAccountInput, withPaymentAccountAdmin } from "@/lib/payment-account-api";
import {
  changePaymentBinding, listPaymentBindingCandidates, paymentAccountBindingChange, paymentBindingService,
} from "@/lib/payment-accounts";

export function GET(req: NextRequest) {
  return withPaymentAccountAdmin(async (_actor, t) => {
    const service = paymentBindingService.safeParse(req.nextUrl.searchParams.get("service"));
    if (!service.success) return NextResponse.json({ error: t.admin.paymentAccounts.invalid }, { status: 400 });
    const query = (req.nextUrl.searchParams.get("q") ?? "").trim().normalize("NFC").slice(0, 180);
    return NextResponse.json({ candidates: await listPaymentBindingCandidates(service.data, query) });
  });
}

export function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withPaymentAccountAdmin(async (actor, t) => {
    const input = await readPaymentAccountInput(req, t, paymentAccountBindingChange);
    if (!input.ok) return input.response;
    await changePaymentBinding((await params).id, input.data, actor);
    return new NextResponse(null, { status: 204 });
  });
}

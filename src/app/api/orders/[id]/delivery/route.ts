import { NextResponse } from "next/server";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { actorFrom } from "@/lib/audit";
import { customerDeliveryInput, deliveryErrorKind, handleCustomerDelivery } from "@/lib/order-delivery";
import { getSession } from "@/lib/session";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = getDict(await getLocale());
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.email) {
    return NextResponse.json({ error: t.api.loginRequired }, { status: 401 });
  }
  const parsed = customerDeliveryInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t.delivery.checkRequired }, { status: 400 });
  const { id } = await params;
  try {
    await handleCustomerDelivery(id, session.userId, parsed.data, actorFrom(session), {
      planName: t.delivery.demoPlan,
      instructions: t.delivery.demoInstructions,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const kind = deliveryErrorKind(error);
    if (kind === "missing") return NextResponse.json({ error: t.api.orderMissing }, { status: 404 });
    if (kind === "stock") return NextResponse.json({ error: t.delivery.stockUnavailable }, { status: 409 });
    if (kind === "conflict") return NextResponse.json({ error: t.delivery.conflict }, { status: 409 });
    throw error;
  }
}

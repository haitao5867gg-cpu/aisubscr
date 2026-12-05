import { NextResponse } from "next/server";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { actorFrom } from "@/lib/audit";
import { adminDeliveryInput, deliveryErrorKind, saveOrderDelivery } from "@/lib/order-delivery";
import { adminAuthResponse, requireAdmin } from "@/lib/session";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = getDict(await getLocale());
  let session;
  try {
    session = await requireAdmin();
  } catch (error) {
    const denied = await adminAuthResponse(error);
    if (denied) return denied;
    throw error;
  }
  const parsed = adminDeliveryInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t.delivery.invalid }, { status: 400 });
  const { id } = await params;
  try {
    const delivery = await saveOrderDelivery(id, parsed.data, actorFrom(session));
    return NextResponse.json({ delivery });
  } catch (error) {
    const kind = deliveryErrorKind(error);
    if (kind === "missing") return NextResponse.json({ error: t.admin.orderMissing }, { status: 404 });
    if (kind === "invalid") return NextResponse.json({ error: t.delivery.invalid }, { status: 400 });
    if (kind === "stock") return NextResponse.json({ error: t.delivery.stockUnavailable }, { status: 409 });
    if (kind === "conflict") return NextResponse.json({ error: t.delivery.conflict }, { status: 409 });
    throw error;
  }
}

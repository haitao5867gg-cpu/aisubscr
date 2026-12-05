import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { actorFrom, writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { imageFieldRejected, productPatchData, productPatchSchema, productSnapshot } from "@/lib/product-input";
import { refreshPublic } from "@/lib/public-content";
import { adminAuthResponse, requireAdmin } from "@/lib/session";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = getDict(await getLocale());
  let session;
  try {
    session = await requireAdmin();
  } catch (error) {
    const denied = await adminAuthResponse(error);
    if (denied) return denied;
    throw error;
  }
  const { id } = await params;
  const parsed = productPatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: imageFieldRejected(parsed.error) ? t.admin.imageInvalid : t.admin.invalidProduct },
      { status: 400 },
    );
  }
  const input = parsed.data;
  const actor = actorFrom(session);
  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.product.findUnique({ where: { id } });
    if (!before) return { kind: "missing" } as const;
    if (input.expectedStock !== undefined && before.stock !== input.expectedStock) {
      return { kind: "stock-changed" } as const;
    }
    const data = productPatchData(input);
    if (input.usesAccountStock ?? before.usesAccountStock) data.stock = 0;
    const product = await tx.product.update({ where: { id }, data });
    await writeAudit(tx, {
      ...actor,
      action: "product.update",
      targetType: "product",
      targetId: id,
      before: productSnapshot(before),
      after: productSnapshot(product),
    });
    return { kind: "updated", product } as const;
  });
  if (result.kind === "missing") {
    return NextResponse.json({ error: t.shop.productMissing }, { status: 404 });
  }
  if (result.kind === "stock-changed") {
    return NextResponse.json({ code: "STOCK_CHANGED", error: t.admin.stockChanged }, { status: 409 });
  }
  refreshPublic("catalog");
  return NextResponse.json({ product: result.product });
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = getDict(await getLocale());
  let session;
  try {
    session = await requireAdmin();
  } catch (error) {
    const denied = await adminAuthResponse(error);
    if (denied) return denied;
    throw error;
  }
  const { id } = await params;
  const before = await prisma.product.findUnique({ where: { id } });
  if (!before) return NextResponse.json({ error: t.shop.productMissing }, { status: 404 });
  const references = await prisma.orderItem.count({ where: { productId: id } });
  const actor = actorFrom(session);
  if (references > 0) {
    const hidden = await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({ where: { id }, data: { active: false } });
      await writeAudit(tx, {
        ...actor,
        action: "product.hide",
        targetType: "product",
        targetId: id,
        before: productSnapshot(before),
        after: productSnapshot(updated),
        note: "ordered",
      });
      return updated;
    });
    refreshPublic("catalog");
    return NextResponse.json({ ok: true, hidden: true, product: hidden });
  }
  try {
    await prisma.$transaction(async (tx) => {
      await tx.product.delete({ where: { id } });
      await writeAudit(tx, {
        ...actor,
        action: "product.delete",
        targetType: "product",
        targetId: id,
        before: productSnapshot(before),
        after: null,
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return NextResponse.json({ error: t.admin.actionFailed }, { status: 409 });
    }
    throw error;
  }
  refreshPublic("catalog");
  return NextResponse.json({ ok: true, hidden: false });
}

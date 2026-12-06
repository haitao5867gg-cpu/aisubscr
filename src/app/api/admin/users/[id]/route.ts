import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { actorFrom, writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { adminAuthResponse, requireAdmin } from "@/lib/session";

const schema = z.union([
  z.strictObject({ role: z.enum(["USER", "ADMIN"]) }),
  z.strictObject({ disabled: z.boolean() }),
]);

const userSnapshot = {
  id: true,
  email: true,
  name: true,
  role: true,
  disabled: true,
  sessionVersion: true,
} as const;

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = getDict(await getLocale());
  try {
    await requireAdmin();
  } catch (error) {
    const denied = await adminAuthResponse(error);
    if (denied) return denied;
    throw error;
  }
  const { id } = await params;
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      disabled: true,
      createdAt: true,
      orders: {
        orderBy: { createdAt: "desc" },
        include: { items: true },
      },
    },
  });
  if (!user) return NextResponse.json({ error: t.admin.userMissing }, { status: 404 });
  return NextResponse.json({ user });
}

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
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t.admin.actionFailed }, { status: 400 });
  const change = parsed.data;
  const roleChange = "role" in change;
  const actor = actorFrom(session);
  if (actor.actorId === id) {
    if (roleChange) return NextResponse.json({ error: t.admin.cannotChangeOwnRole }, { status: 400 });
    if (change.disabled) return NextResponse.json({ error: t.admin.cannotDisableSelf }, { status: 400 });
  }

  const result = await prisma.$transaction(async (tx) => {
    // Recheck the acting admin in the same transaction so concurrent changes
    // cannot let two admins remove each other's access.
    const authorized = await tx.user.findFirst({
      where: { id: actor.actorId, role: "ADMIN", disabled: false, sessionVersion: session.sessionVersion ?? 0 },
      select: { id: true },
    });
    if (!authorized) return { kind: "forbidden" } as const;
    const before = await tx.user.findUnique({ where: { id }, select: userSnapshot });
    if (!before) return { kind: "missing" } as const;
    const unchanged = roleChange ? before.role === change.role : before.disabled === change.disabled;
    if (unchanged) return { kind: "updated", user: before } as const;

    const revokeSessions = roleChange || change.disabled;
    const updated = await tx.user.update({
      where: { id },
      data: { ...change, ...(revokeSessions ? { sessionVersion: { increment: 1 } } : {}) },
      select: userSnapshot,
    });
    await writeAudit(tx, {
      ...actor,
      action: roleChange ? "user.role_change" : change.disabled ? "user.disable" : "user.enable",
      targetType: "user",
      targetId: id,
      before,
      after: updated,
    });
    return { kind: "updated", user: updated } as const;
  });
  if (result.kind === "forbidden") return NextResponse.json({ error: t.api.forbidden }, { status: 403 });
  if (result.kind === "missing") return NextResponse.json({ error: t.admin.userMissing }, { status: 404 });
  return NextResponse.json({ user: result.user });
}

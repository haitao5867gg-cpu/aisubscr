import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { readAdminAiAccountInventory } from "@/lib/admin-ai-account-inventory";
import { aiAccountCreate, createAiAccount } from "@/lib/ai-accounts";
import { actorFrom } from "@/lib/audit";
import { ResourceError } from "@/lib/operations/registration";
import { readMutationJson } from "@/lib/request-guard";
import { adminAuthResponse, requireAdmin } from "@/lib/session";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (error) {
    const denied = await adminAuthResponse(error);
    if (denied) return denied;
    throw error;
  }
  const params = Object.fromEntries(req.nextUrl.searchParams);
  return NextResponse.json(await readAdminAiAccountInventory(params), {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(req: NextRequest) {
  const t = getDict(await getLocale());
  let session;
  try {
    session = await requireAdmin();
  } catch (error) {
    const denied = await adminAuthResponse(error);
    if (denied) return denied;
    throw error;
  }
  const body = await readMutationJson(req, 4096, t.api.forbidden, t.admin.aiAccounts.invalid);
  if (!body.ok) return body.response;
  const parsed = aiAccountCreate.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: t.admin.aiAccounts.invalid }, { status: 400 });

  try {
    const account = await createAiAccount(parsed.data, actorFrom(session));
    return NextResponse.json({ account }, { status: 201 });
  } catch (error) {
    if (error instanceof ResourceError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof Error && error.message === "MAILBOX_UNAVAILABLE")
      return NextResponse.json({ error: "邮箱已占用、状态异常或平台不支持" }, { status: 409 });
    if (error instanceof Error && error.message === "ACCOUNT_PRODUCT_INVALID") {
      return NextResponse.json({ error: t.admin.aiAccounts.productInvalid }, { status: 400 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: t.admin.aiAccounts.duplicate }, { status: 409 });
    }
    throw error;
  }
}

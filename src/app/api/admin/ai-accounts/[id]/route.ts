import { NextRequest, NextResponse } from "next/server";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { aiAccountAdminEdit, editAiAccount } from "@/lib/ai-accounts";
import { actorFrom } from "@/lib/audit";
import { readMutationJson } from "@/lib/request-guard";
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
  const body = await readMutationJson(req, 4096, t.api.forbidden, t.admin.aiAccounts.invalid);
  if (!body.ok) return body.response;
  const parsed = aiAccountAdminEdit.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: t.admin.aiAccounts.invalid }, { status: 400 });

  const result = await editAiAccount((await params).id, parsed.data, actorFrom(session));
  if (result.kind === "changed") return NextResponse.json({error:"账号资料已更新，请刷新后再试"},{status:409});
  if (result.kind === "missing") return NextResponse.json({ error: t.admin.aiAccounts.missing }, { status: 404 });
  if (result.kind === "sold") return NextResponse.json({ error: t.admin.aiAccounts.soldCheck }, { status: 409 });
  if (result.kind === "allocated") return NextResponse.json({ error: t.admin.aiAccounts.allocated }, { status: 409 });
  if (result.kind === "product") return NextResponse.json({ error: t.admin.aiAccounts.productInvalid }, { status: 400 });
  return NextResponse.json({ account: result.account });
}

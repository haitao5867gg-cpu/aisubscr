import { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { getDict, type Dict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { actorFrom, type AuditActor } from "./audit";
import { PaymentAccountError } from "./payment-accounts";
import { readMutationJson } from "./request-guard";
import { adminAuthResponse, requireAdmin } from "./session";
import { isStaging } from "./site";
import { ResourceError } from "./operations/registration";

const errors = {
  invalid: 400,
  missing: 404,
  invalidBinding: 400,
  duplicate: 409,
  accountChanged: 409,
  bindingTaken: 409,
  bindingChanged: 409,
  passwordUnavailable: 503,
};

export async function withPaymentAccountAdmin(
  run: (actor: AuditActor, t: Dict) => Promise<NextResponse>,
) {
  if (!isStaging()) return new NextResponse(null, { status: 404 });
  const t = getDict(await getLocale());
  let response: NextResponse;
  try {
    response = await run(actorFrom(await requireAdmin()), t);
  } catch (error) {
    if (error instanceof ResourceError) {
      response = NextResponse.json({ error: error.message }, { status: 409 });
    } else if (error instanceof PaymentAccountError) {
      response = NextResponse.json({ error: t.admin.paymentAccounts[error.code] }, { status: errors[error.code] });
    } else {
      const denied = await adminAuthResponse(error);
      if (!denied) throw error;
      response = denied;
    }
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function readPaymentAccountInput<T>(req: NextRequest, t: Dict, schema: z.ZodType<T>, limit = 12 * 1024) {
  const error = t.admin.paymentAccounts.invalid;
  const body = await readMutationJson(req, limit, t.api.forbidden, error);
  if (!body.ok) return body;
  const parsed = schema.safeParse(body.value);
  if (!parsed.success) return { ok: false, response: NextResponse.json({ error }, { status: 400 }) } as const;
  return { ok: true, data: parsed.data } as const;
}

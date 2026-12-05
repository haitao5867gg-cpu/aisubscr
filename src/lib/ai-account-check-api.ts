import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export function aiCheckJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function authorizeAiChecker(req: Request) {
  const configured = process.env.AI_ACCOUNT_CHECK_TOKEN?.trim() ?? "";
  if (configured.length < 32) {
    return aiCheckJson({ code: "CHECK_API_DISABLED", error: "The account check API is disabled." }, 404);
  }
  const supplied = /^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (supplied) {
    const expected = createHash("sha256").update(configured).digest();
    const presented = createHash("sha256").update(supplied).digest();
    if (timingSafeEqual(expected, presented)) return null;
  }
  return aiCheckJson({ code: "UNAUTHORIZED", error: "Provide the account check bearer token." }, 401);
}

import { NextRequest } from "next/server";
import { aiCheckJson, authorizeAiChecker } from "@/lib/ai-account-check-api";
import { aiAccountCheckQuery, listAiAccountsToCheck } from "@/lib/ai-accounts";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = authorizeAiChecker(req);
  if (denied) return denied;
  const query = aiAccountCheckQuery.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) return aiCheckJson({ code: "INVALID_QUERY", error: "Invalid account check query." }, 400);
  return aiCheckJson(await listAiAccountsToCheck(query.data));
}

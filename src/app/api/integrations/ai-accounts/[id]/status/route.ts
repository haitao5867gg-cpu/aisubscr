import { NextRequest } from "next/server";
import { aiCheckJson, authorizeAiChecker } from "@/lib/ai-account-check-api";
import { aiAccountCheckReport, recordAiAccountCheck } from "@/lib/ai-accounts";
import { readJsonLimited } from "@/lib/request-guard";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = authorizeAiChecker(req);
  if (denied) return denied;
  const body = await readJsonLimited(req, 4096);
  if (body.tooLarge) return aiCheckJson({ code: "PAYLOAD_TOO_LARGE", error: "Check report is too large." }, 413);
  const parsed = aiAccountCheckReport.safeParse(body.value);
  if (!parsed.success) {
    return aiCheckJson({ code: "INVALID_REPORT", error: "Provide ACTIVE or BANNED and an ISO 8601 checkedAt." }, 400);
  }

  const result = await recordAiAccountCheck((await params).id, parsed.data);
  if (result.kind === "missing") return aiCheckJson({ code: "ACCOUNT_NOT_FOUND", error: "Account was not found." }, 404);
  if (result.kind === "sold") return aiCheckJson({ code: "ACCOUNT_SOLD", error: "Account is no longer in stock." }, 409);
  if (result.kind === "stale") {
    return aiCheckJson({ code: "STALE_CHECK", error: "This result is older than the current account state or conflicts with it." }, 409);
  }
  return aiCheckJson({ applied: result.applied, account: result.account });
}

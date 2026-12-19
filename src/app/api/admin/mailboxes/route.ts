import { NextResponse, type NextRequest } from "next/server";
import { withPaymentAccountAdmin, readPaymentAccountInput } from "@/lib/payment-account-api";
import { mailData, schema, changeMail, MailError } from "@/lib/mailboxes";
import { startConsent, inbox } from "@/lib/mail-graph";
import { ResourceError } from "@/lib/operations/registration";
export function POST(req: NextRequest) {
  return withPaymentAccountAdmin(async (actor, t) => {
    const body = await readPaymentAccountInput(req, t, schema, 512 * 1024);
    if (!body.ok)
      return NextResponse.json(
        { error: "输入格式错误或请求被拒绝，请检查邮箱、日期和文件大小" },
        { status: body.response.status },
      );
    const i = body.data;
    try {
      if (i.op === "auth") return await startConsent(i.id, actor);
      return NextResponse.json(
        i.op === "inbox" ? await inbox(i.id, i.skip, actor) : await changeMail(i, actor),
      );
    } catch (e) {
      return NextResponse.json(
        {
          error:
            e instanceof MailError || e instanceof ResourceError ? e.message : "操作未完成，请刷新后重试",
        },
        { status: 409 },
      );
    }
  });
}

export function GET(req: NextRequest) {
  return withPaymentAccountAdmin(async (actor) =>
    NextResponse.json(await mailData(req.nextUrl.searchParams.get("item") || "", actor.actorId)),
  );
}

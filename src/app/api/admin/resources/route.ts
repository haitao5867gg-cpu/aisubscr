import { NextRequest, NextResponse } from "next/server";
import { withPaymentAccountAdmin } from "@/lib/payment-account-api";
import { readMutationJson } from "@/lib/request-guard";
import { registrationChoices } from "@/lib/operations/registration";
import { resourceMutation } from "@/lib/operations/input";
import { mutateResource } from "@/lib/operations/mutations";

import { resourceInventory } from "@/lib/operations/inventory";
import { resourceNames, type ResourceKind } from "@/lib/operations/shared";

export function GET(req: NextRequest) {
  return withPaymentAccountAdmin(async () => {
    const kind = req.nextUrl.searchParams.get("inventory");
    if (kind !== null) {
      if (!Object.hasOwn(resourceNames, kind))
        return NextResponse.json({ error: "无效的资源类型" }, { status: 400 });
      const data = await resourceInventory(
        kind as ResourceKind,
        Object.fromEntries(req.nextUrl.searchParams),
      );
      if (req.nextUrl.searchParams.get("item") && !data.selected)
        return NextResponse.json({ error: "记录不存在，请刷新列表" }, { status: 404 });
      return NextResponse.json(data);
    }
    const group = req.nextUrl.searchParams.get("choices");
    return NextResponse.json(
      await registrationChoices(group === "phone" || group === "recovery" ? group : "ip"),
    );
  });
}
const errors: Record<string, string> = {
  address: "请输入有效的 IPv4 或 IPv6 出口地址",
  host: "代理主机只需填写域名或 IP，不含协议、端口和凭据",
  number: "请输入含国际区号的手机号，例如 +1 202 555 0100",
  email: "请检查辅助邮箱格式",
  capacity: "关联上限应为 1 到 1000 的整数",
  lastFour: "只需填写信用卡末四位数字",
  label: "请使用简短名称，不要填写完整卡号或手机号",
  issuer: "请检查发卡机构，勿输入完整卡号",
  region: "请检查地区，礼品卡使用两位地区代码",
  currency: "请填写有效的币种代码，例如 USD",
  code: "请输入至少 6 位的兑换编号，仅支持英文字母、数字、空格或短横线",
  purchasedOn: "购买日期不能晚于今天",
  redeemedAt: "请检查兑换时间，不能晚于当前时间",
  amount: "请输入正数面额，最多 4 位小数",
  cost: "请检查实付金额",
  costCurrency: "请检查实付币种",
  note: "请勿在备注中填写代理链接或账号凭据",
  port: "请输入 1 到 65535 之间的端口",
};
export function POST(req: NextRequest) {
  return withPaymentAccountAdmin(async (actor, t) => {
    const body = await readMutationJson(req, 12 * 1024, t.api.forbidden, "请求过大");
    if (!body.ok) return body.response;
    const parsed = resourceMutation.safeParse(body.value);
    if (!parsed.success) {
      const name = String(parsed.error.issues[0].path[0]);
      return NextResponse.json({ error: errors[name] ?? "请检查输入格式并重试" }, { status: 400 });
    }
    return NextResponse.json(await mutateResource(parsed.data, actor));
  });
}

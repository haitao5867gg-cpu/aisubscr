import { zh } from "@/i18n";
import { prepareOutbound } from "./headers";
import { mailDocument, paragraph } from "./template";
import type { OutboundMail } from "./types";

const claudeUrl = "https://claude.ai/";
const subject = "你的 Claude 账号已交付";

export function deliveryGuidanceNotice(receipt: { orderNo: string; loginEmail: string; recipient: string }) {
  const details = [
    `订单 ${receipt.orderNo} 已交付。`,
    `Claude 登录邮箱 ${receipt.loginEmail}`,
    `登录邮件收件邮箱 ${receipt.recipient}`,
  ];
  const steps = [
    "在 Claude 登录页选择「使用邮箱继续（Continue with email）」。",
    "输入上面列出的 Claude 登录邮箱。",
    "到你的收件邮箱查收转发的 Claude 登录邮件。按邮件提示打开登录链接，或在 Claude 登录页输入验证码。",
  ];
  return prepareOutbound({
    to: receipt.recipient,
    subject,
    text: [...details, "", `打开 Claude ${claudeUrl}`, ...steps.map((step, index) => `${index + 1}. ${step}`)].join("\n"),
    html: mailDocument(subject, [
      ...details.map(paragraph),
      `<p><a href="${claudeUrl}">打开 Claude</a></p>`,
      `<ol>${steps.map((step) => `<li>${paragraph(step)}</li>`).join("")}</ol>`,
    ].join(""), zh.mail.footer),
  });
}

export type GuidanceSendResult =
  | { kind: "accepted"; messageId: string }
  | { kind: "retry" | "rejected" | "uncertain" };
export type GuidanceSender = (mail: OutboundMail) => Promise<GuidanceSendResult>;

export function configuredGuidanceSender(): GuidanceSender | null {
  const address = process.env.AISUBSCR_EMAIL_HANDOFF_RELAY_URL?.trim();
  const key = process.env.AISUBSCR_EMAIL_HANDOFF_RELAY_KEY?.trim();
  if (!address || !key || !/^[a-zA-Z0-9_-]{43}$/.test(key)) return null;
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
    !url.hostname.endsWith(".workers.dev") || url.pathname !== "/send") return null;

  return async (mail) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(mail),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
    const body = await response.json().catch(() => null) as { outcome?: unknown; messageId?: unknown } | null;
    if (response.ok && body?.outcome === "accepted" &&
      typeof body.messageId === "string" && body.messageId.length > 0 && body.messageId.length <= 300) {
      return { kind: "accepted", messageId: body.messageId };
    }
    if (response.status === 429 && body?.outcome === "retry") return { kind: "retry" };
    if (body?.outcome === "rejected") return { kind: "rejected" };
    return { kind: "uncertain" };
  };
}

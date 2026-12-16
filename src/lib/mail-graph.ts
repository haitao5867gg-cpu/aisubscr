import { randomBytes, createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "./db";
import type { AuditActor } from "./audit";
import { siteUrl } from "./site";
import { logMail, MailError, readSecret, seal } from "./mailboxes";
const base = "https://login.microsoftonline.com/consumers/oauth2/v2.0/";
const callback = "/api/admin/mailboxes/callback";
const cookie = "__Secure-mailConsent";
const enabled = { archived: false, deliveredAt: null, health: "ACTIVE" };
function params() {
  const client_id = process.env.MAILBOX_MS_CLIENT_ID;
  const client_secret = process.env.MAILBOX_MS_CLIENT_SECRET;
  if (!client_id || !client_secret) throw new MailError("测试站尚未配置 Microsoft 应用");
  return { client_id, client_secret, redirect_uri: siteUrl() + callback, scope: "User.Read Mail.Read" };
}
async function graph(token: string, path: string) {
  const result = await fetch("https://graph.microsoft.com/v1.0/me" + path, {
    headers: { Authorization: "Bearer " + token, Prefer: 'outlook.body-content-type="text"' },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok) throw new MailError("读取失败，请检查微软授权后重试");
  return result.json();
}
export async function startConsent(id: string, actor: AuditActor) {
  const box = await prisma.mailbox.findFirst({ where: { id, ...enabled } });
  if (!box) throw new MailError("仅正常且未交付的邮箱可以授权");
  const { client_id, redirect_uri, scope } = params();
  const state = randomBytes(32).toString("base64url"),
    verifier = randomBytes(48).toString("base64url");
  const query = new URLSearchParams({
    client_id,
    redirect_uri,
    scope,
    state,
    login_hint: box.email,
    response_type: "code",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const response = NextResponse.json({ url: base + "authorize?" + query });
  response.cookies.set(
    cookie,
    seal(
      actor.actorId,
      "state",
      JSON.stringify({ id, state, verifier, time: Date.now(), version: box.updatedAt }),
    ),
    { secure: true, sameSite: "lax", httpOnly: true, path: callback, maxAge: 600 },
  );
  return response;
}
export async function finishConsent(req: NextRequest, actor: AuditActor) {
  const dest = new URL("/admin/mailboxes", siteUrl());
  try {
    const { id, state, verifier, time, version } = JSON.parse(
      readSecret(actor.actorId, "state", req.cookies.get(cookie)?.value ?? null),
    );
    const query = req.nextUrl.searchParams,
      code = query.get("code");
    if (state !== query.get("state") || !code || Date.now() - time > 600000) throw new MailError("授权超时");
    dest.searchParams.set("item", id);
    const res = await fetch(base + "token", {
      method: "POST",
      body: new URLSearchParams({
        ...params(),
        code,
        code_verifier: verifier,
        grant_type: "authorization_code",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new MailError("授权失败");
    const { access_token, expires_in } = await res.json();
    const profile = await graph(access_token, "?$select=mail,userPrincipalName");
    const address = (profile.mail || profile.userPrincipalName)?.toLowerCase();
    if (!address) throw new MailError("邮箱不匹配");
    await prisma.$transaction(async (tx) => {
      const changed = await tx.mailbox.updateMany({
        where: { id, email: address, updatedAt: version, ...enabled },
        data: {
          grant: seal(id, "grant", access_token),
          grantActor: actor.actorId,
          expires: new Date(Date.now() + Math.min(3600, expires_in) * 1000),
        },
      });
      if (changed.count !== 1) throw new MailError("授权状态已改变");
      await logMail(tx, actor, id, "authorize");
    });
    dest.searchParams.set("auth", "ok");
  } catch {
    dest.searchParams.set("auth", "failed");
  }
  const response = NextResponse.redirect(dest);
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(cookie, "", { path: callback, secure: true, maxAge: 0 });
  return response;
}
export async function inbox(id: string, skip: number, actor: AuditActor) {
  const where = { id, ...enabled, grantActor: actor.actorId, expires: { gt: new Date() } };
  const box = await prisma.mailbox.findFirst({ where });
  if (!box) throw new MailError("授权已过期或邮箱已停用");
  const data = await graph(
    readSecret(id, "grant", box.grant),
    "/mailFolders/inbox/messages?$top=10&$skip=" +
      skip +
      "&$orderby=receivedDateTime%20desc&$select=subject,from,receivedDateTime,body",
  );
  await prisma.$transaction(async (tx) => {
    if (
      !(await tx.mailbox.count({ where: { ...where, updatedAt: box.updatedAt, expires: { gt: new Date() } } }))
    )
      throw new MailError("授权已变更");
    await logMail(tx, actor, id, "inbox");
  });
  return {
    more: !!data["@odata.nextLink"],
    messages: data.value.map(
      (m: {
        subject: string;
        from?: { emailAddress: { address: string } };
        receivedDateTime: string;
        body: { content: string };
      }) => ({
        title: m.subject,
        from: m.from?.emailAddress.address ?? "",
        date: m.receivedDateTime,
        text: m.body.content.slice(0, 100000),
      }),
    ),
  };
}

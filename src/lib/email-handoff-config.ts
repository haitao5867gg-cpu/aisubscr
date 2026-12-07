import { z } from "zod";
import { isStaging } from "./site";

const address = z.string().trim().toLowerCase().pipe(z.email().max(90));
const cloudflareId = z.string().regex(/^[a-f0-9]{32}$/i);
const scopeSchema = z.object({
  cloudflareAccountId: cloudflareId,
  zoneId: cloudflareId,
  ruleId: cloudflareId,
  accountId: z.string().min(1).max(80),
  alias: address,
  source: address,
  recipient: address,
  buyer: address,
}).refine(({ alias, source, recipient }) => new Set([alias, source, recipient]).size === 3);

export type EmailHandoffScope = z.infer<typeof scopeSchema>;
export type EmailHandoffConfig = EmailHandoffScope & { token: string };

export function emailHandoffScope(): EmailHandoffScope | null {
  if (!isStaging() || process.env.AISUBSCR_EMAIL_HANDOFF_ENABLED !== "1") return null;
  const parsed = scopeSchema.safeParse({
    cloudflareAccountId: process.env.AISUBSCR_EMAIL_HANDOFF_CF_ACCOUNT,
    zoneId: process.env.AISUBSCR_EMAIL_HANDOFF_CF_ZONE,
    ruleId: process.env.AISUBSCR_EMAIL_HANDOFF_CF_RULE,
    accountId: process.env.AISUBSCR_EMAIL_HANDOFF_ACCOUNT_ID,
    alias: process.env.AISUBSCR_EMAIL_HANDOFF_ALIAS,
    source: process.env.AISUBSCR_EMAIL_HANDOFF_SOURCE,
    recipient: process.env.AISUBSCR_EMAIL_HANDOFF_RECIPIENT,
    buyer: process.env.AISUBSCR_EMAIL_HANDOFF_BUYER,
  });
  return parsed.success ? parsed.data : null;
}

export function emailHandoffConfig(): EmailHandoffConfig | null {
  const scope = emailHandoffScope();
  const token = process.env.AISUBSCR_EMAIL_HANDOFF_TOKEN?.trim();
  return scope && token && token.length >= 16 ? { ...scope, token } : null;
}

import type { Prisma } from "@prisma/client";
import type { EmailRouting } from "./cloudflare-email-routing";
import { prisma } from "./db";
import type { EmailHandoffConfig } from "./email-handoff-config";
import { configuredGuidanceSender, deliveryGuidanceNotice, type GuidanceSender, type GuidanceSendResult } from "./mail/delivery-guidance";
import { isStaging } from "./site";

const RETRY_INTERVAL_MS = 60_000;
const MISSING_RESULT_MS = 120_000;

export async function advanceEmailHandoffGuidance(
  config: EmailHandoffConfig,
  routing: EmailRouting,
  send: GuidanceSender | null = configuredGuidanceSender(),
) {
  if (!isStaging() || !send) return "idle";
  const eligible: Prisma.OrderEmailHandoffWhereInput = {
    aiAccountId: config.accountId,
    recipient: config.recipient,
    status: "DELIVERED",
    deliveredAt: { not: null },
    aiAccount: { accountRefKey: config.alias, stockStatus: "SOLD" },
    order: {
      status: "COMPLETED", paidAt: { not: null }, salesMode: "DEMO", paymentProvider: "MOCK",
      user: { email: config.buyer }, delivery: { publishedAt: { not: null } },
    },
  };
  const handoff = await prisma.orderEmailHandoff.findFirst({
    where: { ...eligible, guidanceStatus: { in: ["PENDING", "RETRY", "SENDING"] } },
    select: {
      orderId: true, destinationId: true, guidanceStatus: true, guidanceAttemptedAt: true,
      order: { select: { orderNo: true } },
      aiAccount: { select: { orderItem: { select: { orderId: true } } } },
    },
  });
  if (!handoff?.destinationId || handoff.aiAccount.orderItem?.orderId !== handoff.orderId) return "idle";

  const startedAt = handoff.guidanceAttemptedAt;
  const elapsed = startedAt ? Date.now() - startedAt.getTime() : Infinity;
  const attempt = {
    orderId: handoff.orderId,
    guidanceStatus: handoff.guidanceStatus,
    guidanceAttemptedAt: startedAt,
  };
  if (handoff.guidanceStatus === "SENDING") {
    if (elapsed < MISSING_RESULT_MS) return "idle";
    // A previous process may have sent the email before persisting the result.
    await prisma.orderEmailHandoff.updateMany({ where: attempt, data: { guidanceStatus: "UNCERTAIN" } });
    return "uncertain";
  }
  if (handoff.guidanceStatus === "RETRY" && elapsed < RETRY_INTERVAL_MS) return "idle";

  try {
    const destination = await routing.readDestination(handoff.destinationId);
    if (!destination.verified || destination.email.toLowerCase() !== config.recipient ||
        await routing.readTarget() !== config.recipient) return "awaiting-route";
  } catch {
    return "awaiting-route";
  }
  const mail = deliveryGuidanceNotice({ orderNo: handoff.order.orderNo, loginEmail: config.alias, recipient: config.recipient });
  if (!mail) return "idle";

  const now = new Date();
  const claim = await prisma.orderEmailHandoff.updateMany({
    where: { ...eligible, ...attempt, destinationId: handoff.destinationId },
    data: { guidanceStatus: "SENDING", guidanceAttemptedAt: now },
  });
  if (claim.count !== 1) return "idle";

  const result = await send(mail).catch((): GuidanceSendResult => ({ kind: "uncertain" }));
  await prisma.orderEmailHandoff.updateMany({
    where: { orderId: handoff.orderId, guidanceStatus: "SENDING", guidanceAttemptedAt: now },
    data: result.kind === "accepted"
      ? { guidanceStatus: "ACCEPTED", guidanceAcceptedAt: new Date(), guidanceMessageId: result.messageId }
      : { guidanceStatus: { retry: "RETRY", rejected: "FAILED", uncertain: "UNCERTAIN" }[result.kind] },
  });
  return result.kind;
}

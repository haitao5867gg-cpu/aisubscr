import type { EmailHandoffConfig } from "./email-handoff-config";

export type RoutingDestination = { id: string; email: string; verified?: string | null };

type RoutingRule = {
  id: string;
  enabled?: boolean;
  name?: string;
  priority?: number;
  source?: string;
  matchers?: { field: string; type: string; value: string }[];
  actions?: { type: string; value?: string[] }[];
};

export class EmailRouteConflict extends Error {}

export interface EmailRouting {
  findOrAddDestination(): Promise<RoutingDestination>;
  readDestination(id: string): Promise<RoutingDestination>;
  readTarget(): Promise<string>;
  switchToRecipient(): Promise<void>;
}

export function cloudflareEmailRouting(config: EmailHandoffConfig): EmailRouting {
  const destinations = `/accounts/${config.cloudflareAccountId}/email/routing/addresses`;
  const rulePath = `/zones/${config.zoneId}/email/routing/rules/${config.ruleId}`;

  async function request<T>(path: string, method = "GET", data?: unknown) {
    const response = await fetch("https://api.cloudflare.com/client/v4" + path, {
      method,
      headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
      ...(data !== undefined && { body: JSON.stringify(data) }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
      redirect: "error",
    });
    const envelope = await response.json().catch(() => null) as { success?: boolean; result?: T } | null;
    if (!response.ok || envelope?.success !== true || envelope.result == null) {
      throw new Error("EMAIL_ROUTING_REQUEST_FAILED");
    }
    return envelope.result;
  }

  function target(rule: RoutingRule) {
    const matcher = rule.matchers?.[0];
    const action = rule.actions?.[0];
    const to = action?.value?.[0]?.toLowerCase();
    if (rule.id !== config.ruleId || rule.enabled !== true || rule.source === "wrangler" ||
      rule.matchers?.length !== 1 || matcher?.field !== "to" || matcher.type !== "literal" ||
      matcher.value.toLowerCase() !== config.alias || rule.actions?.length !== 1 ||
      action?.type !== "forward" || action.value?.length !== 1 ||
      (to !== config.source && to !== config.recipient)) {
      throw new EmailRouteConflict("EMAIL_ROUTE_CONFLICT");
    }
    return to;
  }

  async function readTarget() {
    return target(await request<RoutingRule>(rulePath));
  }

  return {
    async findOrAddDestination() {
      for (let page = 1; page <= 5; page++) {
        const rows = await request<RoutingDestination[]>(destinations + "?per_page=50&page=" + page);
        const found = rows.find((row) => row.email.toLowerCase() === config.recipient);
        if (found) return found;
        if (rows.length < 50) break;
      }
      return request<RoutingDestination>(destinations, "POST", { email: config.recipient });
    },
    readDestination(id) {
      if (!/^[a-f0-9]{32}$/i.test(id)) throw new EmailRouteConflict("EMAIL_DESTINATION_CONFLICT");
      return request<RoutingDestination>(destinations + "/" + id);
    },
    readTarget,
    async switchToRecipient() {
      const rule = await request<RoutingRule>(rulePath);
      if (target(rule) === config.recipient) return;
      await request<RoutingRule>(rulePath, "PUT", {
        actions: [{ type: "forward", value: [config.recipient] }],
        matchers: rule.matchers,
        enabled: rule.enabled,
        name: rule.name,
        priority: rule.priority,
      });
      if (await readTarget() !== config.recipient) throw new Error("EMAIL_ROUTE_READBACK_FAILED");
    },
  };
}

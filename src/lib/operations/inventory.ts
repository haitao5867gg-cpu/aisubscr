import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { parseListPage } from "../list-page";
import { effectiveStatus, type ResourceKind } from "./shared";
import { phoneSelect, recoverySelect } from "./registration";
import { linkedRecords } from "./impact";
import { storeRegion } from "./gifts";

const base = { id: true, status: true, version: true, updatedAt: true } as const;
const orderBy = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.ProxyExitOrderByWithRelationInput[];
const fundingSelect = {
  id: true,
  label: true,
  network: true,
  lastFour: true,
  status: true,
  expiresOn: true,
} as const;
const labelRows = <K extends ResourceKind, T>(kind: K, rows: T[]) => rows.map((r) => ({ ...r, kind }));
async function allRows(kind: ResourceKind) {
  switch (kind) {
    case "ip":
      return labelRows(
        kind,
        await prisma.proxyExit.findMany({
          select: {
            ...base,
            address: true,
            protocol: true,
            port: true,
            host: true,
            provider: true,
            region: true,
            expiresOn: true,
            note: true,
            _count: { select: { mailboxes: true, payments: true, accounts: true } },
          },
          orderBy,
        }),
      );
    case "phone":
      return labelRows(
        kind,
        await prisma.phoneLine.findMany({
          select: { ...base, ...phoneSelect, _count: { select: { payments: true } } },
          orderBy,
        }),
      );
    case "recovery":
      return labelRows(
        kind,
        await prisma.recoveryInbox.findMany({
          select: { ...base, ...recoverySelect, verifiedAt: true },
          orderBy,
        }),
      );
    case "card":
      return labelRows(
        kind,
        await prisma.fundingCard.findMany({
          select: { ...base, ...fundingSelect, issuer: true, _count: { select: { giftCards: true } } },
          orderBy,
        }),
      );
    case "gift":
      return labelRows(
        kind,
        await prisma.appleGiftCard.findMany({
          select: {
            ...base,
            stockNo: true,
            lastFour: true,
            region: true,
            amount: true,
            currency: true,
            purchasedOn: true,
            cost: true,
            costCurrency: true,
            redeemedAt: true,
            entryId: true,
            fundingCard: { select: fundingSelect },
            account: { select: { id: true, email: true } },
          },
          orderBy,
        }),
      );
  }
}
export type ResourceRow = Awaited<ReturnType<typeof allRows>>[number];
export type InventoryParams = Record<string, string | string[] | undefined>;
export const param = (params: InventoryParams, key: string) =>
  typeof params[key] === "string" ? params[key].trim().slice(0, 180) : "";

function searchTerms(r: ResourceRow) {
  switch (r.kind) {
    case "ip":
      return [r.address, r.host, r.region, r.provider, r.protocol, r.note];
    case "phone":
      return [r.label, r.region, r.lastFour];
    case "recovery":
      return [r.email];
    case "card":
      return [r.label, r.lastFour, r.network, r.issuer];
    case "gift":
      return [
        r.stockNo,
        r.lastFour,
        r.account?.email,
        r.currency,
        r.region,
        r.fundingCard?.label,
        r.fundingCard?.lastFour,
      ];
  }
}

async function withoutRegistrationIp() {
  const where = { registrationIpId: null };
  const select = { id: true, updatedAt: true } as const;
  const [boxes, stores, accounts] = await prisma.$transaction([
    prisma.mailbox.findMany({
      where,
      select: { ...select, email: true, batch: true, archived: true, deliveredAt: true },
      orderBy,
    }),
    prisma.paymentAccount.findMany({
      where,
      select: { ...select, email: true, provider: true, region: true },
      orderBy,
    }),
    prisma.aiAccount.findMany({ where, select: { ...select, accountRef: true, platform: true }, orderBy }),
  ]);
  return [
    ...boxes.map((b) => ({
      ...b,
      target: "mailbox" as const,
      name: b.email,
      hint: "邮箱 · " + b.batch + (b.archived ? " · 已归档" : b.deliveredAt ? " · 已模拟交付" : ""),
    })),
    ...stores.map((a) => ({
      ...a,
      target: "payment_account" as const,
      name: a.email,
      hint: (a.provider === "APPLE" ? "苹果账号" : "谷歌账号") + (a.region ? " · " + a.region : ""),
    })),
    ...accounts.map((a) => ({
      ...a,
      target: "ai_account" as const,
      name: a.accountRef,
      hint: "AI 账号 · " + a.platform,
    })),
  ];
}

export async function resourceInventory(kind: ResourceKind, params: InventoryParams) {
  const query = param(params, "q"),
    status = param(params, "status"),
    item = param(params, "item"),
    tab = param(params, "tab");
  const all = await allRows(kind);
  if (kind === "ip" || kind === "phone" || kind === "recovery")
    all.sort((a, b) => Number(b.status === "RISK") - Number(a.status === "RISK"));
  const selected = tab === "new" ? undefined : all.find((r) => r.id === item);
  const counts: Record<string, number> = { ALL: all.length };
  const balances = new Map<string, Prisma.Decimal>();
  let linked = 0,
    capacity = 0,
    maxUsage = 0;
  for (const r of all) {
    const key = effectiveStatus(r);
    counts[key] = (counts[key] ?? 0) + 1;
    if (r.kind === "gift" && r.status === "AVAILABLE")
      balances.set(r.currency, (balances.get(r.currency) ?? new Prisma.Decimal(0)).plus(r.amount));
    if (r.kind === "recovery") {
      linked += r._count.mailboxes;
      maxUsage = Math.max(maxUsage, r._count.mailboxes);
      if (r.status === "ACTIVE") capacity += Math.max(0, r.capacity - r._count.mailboxes);
      if (r._count.mailboxes >= r.capacity) counts.FULL = (counts.FULL ?? 0) + 1;
    }
  }
  const matches = all.filter(
    (r) =>
      (!status ||
        (status === "FULL"
          ? r.kind === "recovery" && r._count.mailboxes >= r.capacity
          : effectiveStatus(r) === status)) &&
      (!query || searchTerms(r).join(" ").toLowerCase().includes(query.toLowerCase())),
  );
  const pageSize = 20,
    totalPages = Math.max(1, Math.ceil(matches.length / pageSize)),
    page = Math.min(totalPages, parseListPage(params.page));
  const [groups, history, cards, apples, unassigned] = await Promise.all([
    selected ? linkedRecords(kind, selected.id) : [],
    selected
      ? prisma.auditLog.findMany({
          where: { targetType: kind, targetId: selected.id },
          orderBy: { createdAt: "desc" },
          take: 40,
          select: { id: true, action: true, actorEmail: true, createdAt: true, afterJson: true },
        })
      : [],
    kind === "gift" && (tab === "new" || tab === "edit")
      ? prisma.fundingCard.findMany({ select: fundingSelect, orderBy: { label: "asc" } })
      : [],
    selected?.kind === "gift" && tab === "redeem"
      ? prisma.paymentAccount.findMany({
          where: { provider: "APPLE" },
          orderBy: { email: "asc" },
          select: {
            id: true,
            email: true,
            status: true,
            region: true,
            balance: true,
            currency: true,
            updatedAt: true,
          },
        })
      : [],
    selected?.kind === "ip" && tab === "backfill" ? withoutRegistrationIp() : [],
  ]);
  const accounts =
    selected?.kind === "gift"
      ? apples.filter(
          (a) =>
            storeRegion(a.region) === selected.region && (!a.currency || a.currency === selected.currency),
        )
      : [];
  return {
    kind,
    counts,
    status,
    query,
    page,
    totalPages,
    count: matches.length,
    rows: matches.slice((page - 1) * pageSize, page * pageSize),
    selected,
    tab,
    groups,
    unassigned,
    cards,
    accounts,
    history: history.map(({ afterJson, ...h }) => ({
      ...h,
      status: afterJson ? (JSON.parse(afterJson).status as string | undefined) : undefined,
    })),
    balances: [...balances].map(([currency, n]) => n.toFixed() + " " + currency),
    recovery: { linked, capacity, maxUsage },
  };
}
export type ResourceInventory = Awaited<ReturnType<typeof resourceInventory>>;

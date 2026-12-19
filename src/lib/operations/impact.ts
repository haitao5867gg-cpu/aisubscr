import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { resourceUrl, type ResourceKind } from "./shared";

export type LinkedRecord = { name: string; hint: string; href: string; direct?: boolean };
export type LinkGroup = { title: string; rows: LinkedRecord[] };
export const appleLink = (id: string, tab = "profile") =>
  "/admin/payment-accounts?item=" + encodeURIComponent(id) + "&tab=" + tab;
export const aiLink = (id: string) => "/admin/ai-accounts?item=" + encodeURIComponent(id);
export const mailboxLink = (id: string) => "/admin/mailboxes?item=" + encodeURIComponent(id);
const providerLabel = (provider: string) => (provider === "APPLE" ? "Apple" : "Google");
const orderStates: Record<string, string> = {
  PENDING: "待支付",
  PAYING: "支付中",
  PAID: "待交付",
  COMPLETED: "已完成",
  REFUNDED: "已退款",
  REFUNDING: "退款中",
  CANCELLED: "已取消",
  FAILED: "失败",
  EXPIRED: "已过期",
};

const storeSelect = { id: true, email: true, provider: true, registrationIpId: true } as const;
const boxSelect = {
  id: true,
  email: true,
  registrationIpId: true,
  archived: true,
  deliveredAt: true,
  owner: { select: { id: true, email: true } },
} as const;

// Traverse the actual service bindings only. An account sharing the same customer
// or a similar address is not evidence that it used this exit.
export async function linkedRecords(kind: ResourceKind, id: string): Promise<LinkGroup[]> {
  if (kind === "card") {
    const gifts = await prisma.appleGiftCard.findMany({
      where: { fundingCardId: id },
      orderBy: { purchasedOn: "desc" },
      select: {
        id: true,
        stockNo: true,
        amount: true,
        currency: true,
        purchasedOn: true,
        status: true,
        account: { select: { email: true } },
      },
    });
    return [
      {
        title: "购买的礼品卡",
        rows: gifts.map((g) => ({
          name: g.stockNo,
          hint: [
            g.purchasedOn,
            g.amount + " " + g.currency,
            g.account?.email ??
              ({ AVAILABLE: "待兑换", HOLD: "已暂停", VOID: "已作废" } as Record<string, string>)[g.status],
          ].join(" · "),
          href: resourceUrl("gift", g.id),
        })),
      },
    ];
  }
  if (kind === "gift") {
    const g = await prisma.appleGiftCard.findUnique({
      where: { id },
      select: {
        fundingCard: { select: { id: true, label: true, lastFour: true } },
        account: { select: storeSelect },
        entryId: true,
      },
    });
    return [
      {
        title: "购卡与入账",
        rows: [
          ...(g?.fundingCard
            ? [
                {
                  name: g.fundingCard.label + " · " + g.fundingCard.lastFour,
                  hint: "购卡信用卡",
                  href: resourceUrl("card", g.fundingCard.id),
                },
              ]
            : []),
          ...(g?.account
            ? [
                {
                  name: g.account.email,
                  hint: g.entryId ? "查看苹果余额流水 #" + g.entryId : "历史兑换 · 未重复入账",
                  href: appleLink(g.account.id, "ledger"),
                },
              ]
            : []),
        ],
      },
    ];
  }
  const mailboxFilter: Prisma.MailboxWhereInput | undefined =
    kind === "ip" ? { registrationIpId: id } : kind === "recovery" ? { recoveryId: id } : undefined;
  const storeFilter: Prisma.PaymentAccountWhereInput | undefined =
    kind === "ip" ? { registrationIpId: id } : kind === "phone" ? { phoneLineId: id } : undefined;
  const links: Prisma.AiAccountWhereInput[] = [];
  if (kind === "ip") links.push({ registrationIpId: id });
  if (mailboxFilter) links.push({ mailbox: { is: mailboxFilter } });
  if (storeFilter) links.push({ paymentBinding: { is: { paymentAccount: { is: storeFilter } } } });
  const [directBoxes, directStores, accounts] = await prisma.$transaction([
    prisma.mailbox.findMany({ where: mailboxFilter ?? { id: { in: [] } }, select: boxSelect }),
    prisma.paymentAccount.findMany({ where: storeFilter ?? { id: { in: [] } }, select: storeSelect }),
    prisma.aiAccount.findMany({
      where: { OR: links },
      select: {
        id: true,
        accountRef: true,
        platform: true,
        registrationIpId: true,
        stockStatus: true,
        mailbox: { select: boxSelect },
        paymentBinding: { select: { paymentAccount: { select: storeSelect } } },
        orderItem: {
          select: {
            order: {
              select: { id: true, orderNo: true, status: true, user: { select: { id: true, email: true } } },
            },
          },
        },
      },
    }),
  ]);
  const boxes = new Map<string, LinkedRecord>(),
    stores = new Map<string, LinkedRecord>(),
    orders = new Map<string, LinkedRecord>(),
    users = new Map<string, LinkedRecord>();
  const addUser = (user: { email: string; id: string }, hint: string) =>
    users.set(user.id, { name: user.email, hint, href: "/admin/users/" + user.id });
  function addMailbox(b: (typeof directBoxes)[number], direct: boolean) {
    if (boxes.has(b.id)) return;
    const reason = direct ? (kind === "ip" ? "使用此 IP 注册" : "使用此辅助邮箱") : "经 AI 账号关联";
    boxes.set(b.id, {
      name: b.email,
      hint: [
        reason,
        b.archived ? "已归档" : b.deliveredAt ? "已模拟交付" : b.owner ? "已分配" : "未分配",
      ].join(" · "),
      href: mailboxLink(b.id),
      direct,
    });
    if (b.owner) addUser(b.owner, "邮箱归属");
  }
  function addStore(a: (typeof directStores)[number], direct: boolean) {
    if (stores.has(a.id)) return;
    const reason = direct ? (kind === "ip" ? "使用此 IP 注册" : "使用此手机号") : "经 AI 账号关联";
    stores.set(a.id, {
      name: a.email,
      hint: providerLabel(a.provider) + " · " + reason,
      href: appleLink(a.id),
      direct,
    });
  }
  directBoxes.forEach((b) => addMailbox(b, true));
  directStores.forEach((a) => addStore(a, true));
  const services = accounts.map((a) => {
    const box = a.mailbox,
      store = a.paymentBinding?.paymentAccount,
      order = a.orderItem?.order;
    const direct = kind === "ip" && a.registrationIpId === id;
    const source = [
      direct ? "使用此 IP 注册" : null,
      box && boxes.get(box.id)?.direct ? "关联邮箱" : null,
      store && stores.get(store.id)?.direct ? "关联支付账号" : null,
    ].filter(Boolean);
    if (box) addMailbox(box, false);
    if (store) addStore(store, false);
    if (order) {
      orders.set(order.id, {
        name: order.orderNo,
        hint: order.user.email + " · " + (orderStates[order.status] ?? order.status),
        href: "/admin/orders/" + order.id,
      });
      addUser(order.user, "订单客户");
    }
    return {
      name: a.platform + " · " + a.accountRef,
      hint: source.join(" / ") + " · " + (a.stockStatus === "SOLD" ? "已售" : order ? "已预留" : "在库"),
      direct,
      href: aiLink(a.id),
    };
  });
  return [
    { title: "AI 订阅账号", rows: services },
    { title: "邮箱", rows: [...boxes.values()] },
    { title: "苹果与谷歌账号", rows: [...stores.values()] },
    { title: "关联订单", rows: [...orders.values()] },
    { title: "客户", rows: [...users.values()] },
  ];
}

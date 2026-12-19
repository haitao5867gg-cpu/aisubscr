import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { formatShanghai } from "../admin-stats";
import { serviceFor } from "../mailbox-service";
import { aiLink, appleLink, mailboxLink } from "./impact";
import { businessDate, effectiveStatus, phoneLabel, resourceStates, resourceUrl, type IpRef } from "./shared";
import { ipSelect, phoneSelect } from "./registration";

export const taskNames = {
  delivery: "待交付",
  risk: "风险与异常",
  missing: "资料待补",
  check: "待检查",
  expiry: "到期提醒",
} as const;
export type Category = keyof typeof taskNames;
export type WorkItem = {
  category: Category;
  type: string;
  name: string;
  reason: string;
  href: string;
  action: string;
  priority: number;
  date?: string;
  search?: string;
};
export type TaskTotals = Record<Category, number>;
const DAY = 86400000;
export const reviewSelect = {
  id: true,
  platform: true,
  accountRef: true,
  stockStatus: true,
  checkStatus: true,
  checkedAt: true,
  registrationIp: { select: ipSelect },
  subscriptionEndsOn: true,
  subscriptionStartsOn: true,
  mailbox: {
    select: {
      id: true,
      email: true,
      registrationIp: { select: ipSelect },
      health: true,
      archived: true,
      ownerId: true,
      deliveredAt: true,
      recoveryInbox: { select: { id: true, status: true } },
    },
  },
  paymentBinding: {
    select: {
      paymentAccount: {
        select: {
          id: true,
          provider: true,
          email: true,
          status: true,
          registrationIp: { select: ipSelect },
          phoneLine: { select: { id: true, status: true, expiresOn: true } },
        },
      },
    },
  },
} satisfies Prisma.AiAccountSelect;
type ReviewAccount = Prisma.AiAccountGetPayload<{ select: typeof reviewSelect }>;

export function reviewAccount(a: ReviewAccount, ownerId: string, through: string | null, now = new Date()) {
  const today = businessDate(now),
    problems: string[] = [],
    missing: string[] = [];
  const box = a.mailbox,
    pay = a.paymentBinding?.paymentAccount;
  const checkIp = (ip: IpRef | null, label: string) => {
    if (!ip) missing.push(label + "注册 IP");
    else if (effectiveStatus(ip, today) !== "ACTIVE")
      problems.push(label + "注册 IP " + resourceStates[effectiveStatus(ip, today)]);
  };
  checkIp(a.registrationIp, "AI");
  if (a.checkStatus !== "ACTIVE" || !a.checkedAt)
    problems.push(a.checkStatus === "BANNED" ? "AI 账号已封禁" : "AI 账号待检查");
  const hours = Number(process.env.AISUBSCR_ACCOUNT_CHECK_MAX_AGE_HOURS);
  if (a.checkedAt && Number.isFinite(hours) && hours > 0 && +a.checkedAt < +now - hours * 3600000)
    problems.push("检查已过期");
  if (a.subscriptionStartsOn && a.subscriptionStartsOn > today) problems.push("平台订阅尚未生效");
  if (a.subscriptionEndsOn && a.subscriptionEndsOn < today) problems.push("平台订阅已到期");
  else if (a.subscriptionEndsOn && through && a.subscriptionEndsOn < through)
    problems.push("平台订阅早于客户服务期结束");
  if (!a.subscriptionEndsOn && through) missing.push("平台订阅到期日");
  if (box) {
    checkIp(box.registrationIp, "邮箱");
    if (box.ownerId !== ownerId) problems.push("邮箱归属与客户不一致");
    if (box.archived || box.health !== "ACTIVE") problems.push("邮箱不可用");
    if (!box.recoveryInbox) missing.push("辅助邮箱");
    else if (box.recoveryInbox.status !== "ACTIVE") problems.push("辅助邮箱待查");
  } else if (serviceFor(a.platform)) missing.push("关联邮箱");
  if (pay) {
    checkIp(pay.registrationIp, "支付账号");
    if (pay.status !== "ACTIVE") problems.push("支付账号待核验");
    if (pay.provider === "APPLE" && !pay.phoneLine) missing.push("苹果账号手机号关联");
    else if (pay.phoneLine && effectiveStatus(pay.phoneLine) !== "ACTIVE") problems.push("手机号待查");
  } else if (serviceFor(a.platform)) missing.push("关联支付账号");
  return { problems, missing };
}

export async function workItems(now = new Date()) {
  const today = businessDate(now),
    soon = businessDate(new Date(+now + 7 * DAY));
  const [ips, phones, inboxes, cards, gifts, mail, stores, accounts, orders] = await prisma.$transaction([
    prisma.proxyExit.findMany({
      select: { ...ipSelect, _count: { select: { accounts: true, payments: true, mailboxes: true } } },
    }),
    prisma.phoneLine.findMany({ select: { ...phoneSelect, _count: { select: { payments: true } } } }),
    prisma.recoveryInbox.findMany({
      select: {
        id: true,
        email: true,
        capacity: true,
        status: true,
        _count: { select: { mailboxes: true } },
      },
    }),
    prisma.fundingCard.findMany({
      select: { id: true, label: true, lastFour: true, expiresOn: true, status: true },
    }),
    prisma.appleGiftCard.findMany({ where: { status: "HOLD" }, select: { id: true, stockNo: true } }),
    prisma.mailbox.findMany({
      where: {
        archived: false,
        OR: [{ registrationIpId: null }, { recoveryId: null }, { health: { not: "ACTIVE" } }],
      },
      select: {
        id: true,
        email: true,
        registrationIpId: true,
        recoveryId: true,
        health: true,
        deliveredAt: true,
      },
    }),
    prisma.paymentAccount.findMany({
      where: {
        OR: [
          { registrationIpId: null },
          { status: { not: "ACTIVE" } },
          { provider: "APPLE", phoneLineId: null },
        ],
      },
      select: {
        id: true,
        email: true,
        provider: true,
        status: true,
        registrationIpId: true,
        phoneLineId: true,
      },
    }),
    prisma.aiAccount.findMany({
      select: {
        id: true,
        platform: true,
        accountRef: true,
        stockStatus: true,
        registrationIpId: true,
        mailboxId: true,
        productId: true,
        checkStatus: true,
        checkedAt: true,
        subscriptionEndsOn: true,
        orderItemId: true,
        paymentBinding: { select: { paymentAccountId: true } },
      },
    }),
    prisma.order.findMany({
      where: {
        OR: [
          { status: "PAID" },
          {
            status: "COMPLETED",
            delivery: { subscriptionEndsAt: { gte: now, lte: new Date(+now + 7 * DAY) } },
          },
        ],
      },
      orderBy: { paidAt: "asc" },
      select: {
        id: true,
        orderNo: true,
        status: true,
        user: { select: { email: true } },
        paidAt: true,
        delivery: { select: { estimatedAt: true, publishedAt: true, subscriptionEndsAt: true } },
        items: { select: { productName: true, deliveryMinutes: true } },
      },
    }),
  ]);
  const items: WorkItem[] = [];
  function add(
    category: Category,
    type: string,
    name: string,
    href: string,
    reason: string,
    action: string,
    priority = 2,
    date?: string,
    search?: string,
  ) {
    items.push({ category, type, name, reason, action, href, priority, date, search });
  }
  function resource(
    kind: "ip" | "phone" | "card",
    r: { id: string; expiresOn: string | null; status: string },
    name: string,
    count: number,
  ) {
    const href = resourceUrl(kind, r.id),
      type = kind === "ip" ? "代理 IP" : kind === "phone" ? "手机号" : "信用卡";
    if (r.status === "RISK" || (r.status === "DISABLED" && count > 0))
      add(
        "risk",
        type,
        name,
        href,
        resourceStates[r.status] + (count ? " · 直接关联 " + count + " 条记录" : ""),
        "查关联",
        count ? 0 : 1,
      );
    if (r.status === "ACTIVE" && r.expiresOn && r.expiresOn <= soon.slice(0, r.expiresOn.length)) {
      const expired = effectiveStatus(r, today) === "EXPIRED";
      add(
        "expiry",
        type,
        name,
        href,
        expired ? "已到期" : "即将到期",
        "查看资源",
        expired ? 0 : 1,
        r.expiresOn,
      );
    }
  }
  for (const r of ips)
    resource("ip", r, r.address, r._count.accounts + r._count.payments + r._count.mailboxes);
  for (const r of phones) {
    resource("phone", r, phoneLabel(r), r._count.payments);
    if (r.region === "待补地区" && r.status === "ACTIVE")
      add("missing", "手机号", phoneLabel(r), resourceUrl("phone", r.id), "缺少地区", "补资料");
  }
  for (const r of cards) resource("card", r, r.label + " · " + r.lastFour, 0);
  for (const g of gifts) add("risk", "礼品卡", g.stockNo, resourceUrl("gift", g.id), "已暂停兑换", "查详情");
  const assignments = inboxes.reduce((sum, i) => sum + i._count.mailboxes, 0);
  for (const i of inboxes) {
    const used = i._count.mailboxes,
      href = resourceUrl("recovery", i.id);
    if (i.status === "PENDING")
      add("check", "辅助邮箱", i.email, href, "待核验收信 · 已关联 " + used + " 个邮箱", "去核验");
    if (
      i.status === "RISK" ||
      (i.status === "DISABLED" && used) ||
      used > i.capacity ||
      (used > 1 && used === assignments)
    ) {
      const reason =
        i.status === "RISK" || i.status === "DISABLED"
          ? resourceStates[i.status]
          : used > i.capacity
            ? "已超出上限"
            : "关联集中在同一收件箱";
      add("risk", "辅助邮箱", i.email, href, reason + " · " + used + " 个邮箱", "查关联", used ? 0 : 1);
    }
  }
  for (const b of mail) {
    const href = mailboxLink(b.id),
      fields = [
        !b.registrationIpId ? "注册 IP" : "",
        !b.deliveredAt && !b.recoveryId ? "辅助邮箱" : "",
      ].filter(Boolean);
    if (fields.length) add("missing", "邮箱", b.email, href, "缺少" + fields.join("、"), "补资料");
    if (!b.deliveredAt && b.health !== "ACTIVE")
      add(
        b.health === "PENDING" ? "check" : "risk",
        "邮箱",
        b.email,
        href,
        b.health === "PENDING" ? "待验证" : "邮箱状态异常",
        "查详情",
      );
  }
  for (const a of stores) {
    const href = appleLink(a.id),
      type = a.provider === "APPLE" ? "苹果账号" : "谷歌账号";
    const fields = [
      !a.registrationIpId ? "注册 IP" : "",
      a.provider === "APPLE" && !a.phoneLineId ? "手机号关联" : "",
    ].filter(Boolean);
    if (fields.length) add("missing", type, a.email, href, "缺少" + fields.join("、"), "补资料");
    if (a.status !== "ACTIVE")
      add(
        a.status === "UNKNOWN" ? "check" : "risk",
        type,
        a.email,
        href,
        a.status === "UNKNOWN" ? "状态待核验" : "支付账号异常或停用",
        "查详情",
      );
  }
  const hours = Number(process.env.AISUBSCR_ACCOUNT_CHECK_MAX_AGE_HOURS);
  for (const a of accounts) {
    const name = a.platform + " · " + a.accountRef,
      href = aiLink(a.id),
      stock = a.stockStatus === "IN_STOCK",
      service = serviceFor(a.platform);
    if (a.checkStatus === "BANNED" && stock) add("risk", "AI 账号", name, href, "已封禁", "查看账号", 0);
    if (
      stock &&
      (a.checkStatus === "UNKNOWN" ||
        (a.checkStatus === "ACTIVE" &&
          (!a.checkedAt || (Number.isFinite(hours) && hours > 0 && +a.checkedAt < +now - hours * 3600000))))
    )
      add(
        "check",
        "AI 账号",
        name,
        href,
        a.checkedAt ? "检查结果待更新" : "未检查",
        "去检查",
        a.orderItemId ? 0 : 1,
      );
    const fields = [
      !a.registrationIpId ? "注册 IP" : "",
      stock && service && !a.mailboxId ? "邮箱" : "",
      stock && service && !a.paymentBinding ? "支付账号" : "",
      stock && !a.productId ? "商品" : "",
      stock && service && !a.subscriptionEndsOn ? "订阅到期日" : "",
    ].filter(Boolean);
    if (fields.length) add("missing", "AI 账号", name, href, "缺少" + fields.join("、"), "补资料");
    if (a.subscriptionEndsOn && a.subscriptionEndsOn <= soon)
      add(
        "expiry",
        "平台订阅",
        name,
        href,
        a.subscriptionEndsOn < today ? "平台订阅已到期" : "平台订阅即将到期",
        "查看账号",
        a.subscriptionEndsOn < today ? 0 : 1,
        a.subscriptionEndsOn,
      );
  }
  for (const order of orders) {
    const href = "/admin/orders/" + order.id;
    const products = order.items.map((i) => i.productName).join("、");
    const customer = order.user.email;
    if (order.status === "PAID") {
      const minutes = order.items.flatMap((i) => (i.deliveryMinutes ? [i.deliveryMinutes] : []));
      const expected =
        order.delivery?.estimatedAt ??
        (order.paidAt && minutes.length ? new Date(+order.paidAt + Math.min(...minutes) * 60000) : null);
      const waiting = !!order.delivery?.publishedAt,
        late = expected && expected < now && !waiting;
      add(
        "delivery",
        waiting ? "待客户确认" : late ? "交付超时" : "待交付",
        order.orderNo,
        href,
        customer + " · " + products,
        waiting ? "核对进度" : "处理订单",
        late ? 0 : waiting ? 2 : 1,
        waiting
          ? "已发布 " + formatShanghai(order.delivery!.publishedAt!)
          : expected
            ? "预计 " + formatShanghai(expected)
            : undefined,
        customer,
      );
    }
    const end = order.delivery?.subscriptionEndsAt;
    if (end && end >= now && +end <= +now + 7 * DAY)
      add(
        "expiry",
        "客户服务",
        order.orderNo,
        href,
        customer + " · " + products,
        "查看订单",
        1,
        formatShanghai(end),
      );
  }
  return items.sort((a, b) => a.priority - b.priority || (a.date ?? "").localeCompare(b.date ?? ""));
}

export function taskTotals(items: WorkItem[]) {
  const counts: TaskTotals = { delivery: 0, risk: 0, expiry: 0, check: 0, missing: 0 };
  for (const item of items) counts[item.category]++;
  return counts;
}

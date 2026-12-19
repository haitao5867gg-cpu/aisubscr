export const resourceNames = {
  ip: "代理 IP",
  phone: "手机号",
  recovery: "辅助邮箱",
  card: "信用卡",
  gift: "礼品卡",
};
export type ResourceKind = keyof typeof resourceNames;
export const resourceStates: Record<string, string> = {
  ACTIVE: "正常",
  RISK: "有风险",
  DISABLED: "已停用",
  PENDING: "待核验",
  EXPIRED: "已到期",
  AVAILABLE: "待兑换",
  REDEEMED: "已兑换",
  HOLD: "已暂停",
  VOID: "已作废",
};

export function resourceUrl(kind: ResourceKind, item?: string) {
  const base = kind === "card" || kind === "gift" ? "/admin/funding" : "/admin/resources";
  return base + "?kind=" + kind + (item ? "&item=" + encodeURIComponent(item) : "");
}

export function businessDate(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

export function effectiveStatus(r: { status: string; expiresOn?: string | null }, today = businessDate()) {
  return r.status === "ACTIVE" && r.expiresOn && r.expiresOn < today.slice(0, r.expiresOn.length)
    ? "EXPIRED"
    : r.status;
}

export function inboxKey(value: string) {
  const email = value.trim().toLowerCase();
  const [name, domain] = email.split("@");
  return domain === "gmail.com" || domain === "googlemail.com"
    ? name.split("+")[0].replaceAll(".", "") + "@gmail.com"
    : email;
}

export const resourceActions: Record<string, string> = {
  "ip.create": "录入代理 IP",
  "ip.edit": "修改代理 IP",
  "ip.backfill": "补录历史注册 IP",
  "payment_account.registration": "修改注册 IP",
  "ai_account.subscription": "更新平台订阅日期",
  "phone.create": "录入手机号",
  "phone.edit": "修改手机号",
  "phone.reveal": "查看手机号",
  "recovery.create": "录入辅助邮箱",
  "recovery.edit": "修改辅助邮箱",
  "card.create": "录入信用卡",
  "card.edit": "修改信用卡",
  "gift.create": "礼品卡入库",
  "gift.edit": "修改礼品卡",
  "gift.reveal": "查看兑换编号",
  "gift.redeem": "登记兑换并入账",
  "gift.history": "补录历史兑换",
  "payment_account.gift": "礼品卡充值",
  "ai_account.registration": "修改注册 IP",
  "mailbox.registration": "修改注册 IP",
};

export type IpRef = { id: string; address: string; status: string; expiresOn: string | null };
export type PhoneRef = {
  id: string;
  label: string;
  region: string;
  lastFour: string;
  status: string;
  expiresOn: string | null;
};
export type RecoveryRef = {
  id: string;
  email: string;
  capacity: number;
  status: string;
  _count: { mailboxes: number };
};
export type Choices = { ips: IpRef[]; phones: PhoneRef[]; recoveries: RecoveryRef[] };
export const phoneLabel = (phone: PhoneRef) =>
  phone.label + " · " + phone.region + " · •••• " + phone.lastFour;

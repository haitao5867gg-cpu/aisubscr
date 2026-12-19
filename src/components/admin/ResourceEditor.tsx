"use client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { ResourceInventory, ResourceRow } from "@/lib/operations/inventory";
import {
  businessDate,
  effectiveStatus,
  resourceNames,
  resourceStates,
  resourceUrl,
  type ResourceKind,
} from "@/lib/operations/shared";
import type { Mutation } from "@/lib/operations/input";
import { Icon } from "./Icon";
import { CurrencyCodes } from "./Controls";

type Submit = (body: Mutation) => void;
type Props = { data: ResourceInventory; save: Submit; close: () => void; busy: boolean };
const options: Record<ResourceKind, string[]> = {
  ip: ["ACTIVE", "RISK", "DISABLED"],
  phone: ["ACTIVE", "RISK", "DISABLED"],
  recovery: ["PENDING", "ACTIVE", "RISK", "DISABLED"],
  card: ["ACTIVE", "RISK", "DISABLED"],
  gift: ["AVAILABLE", "HOLD", "VOID"],
};
type Fields = { row?: ResourceRow };
function StateField({ kind, row }: { kind: ResourceKind } & Fields) {
  return (
    <label className="label">
      状态
      <select className="input" name="status" defaultValue={row?.status ?? options[kind][0]}>
        {options[kind].map((v) => (
          <option key={v} value={v}>
            {v === "ACTIVE" && kind === "recovery" ? "正常 · 已核验收信" : resourceStates[v]}
          </option>
        ))}
      </select>
    </label>
  );
}
function IpFields({ row }: Fields) {
  const r = row?.kind === "ip" ? row : null;
  return (
    <>
      <label className="label ops-span">
        出口 IP
        <input
          className="input"
          aria-label="出口 IP"
          name="address"
          placeholder="IPv4 或 IPv6，如 203.0.113.12"
          defaultValue={r?.address}
          readOnly={!!r}
          required
          maxLength={45}
        />
        <span className="ops-field-hint">以注册时看到的出口地址为准。地址变更后请新增记录。</span>
      </label>
      <label className="label">
        服务商
        <input className="input" name="provider" maxLength={64} defaultValue={r?.provider ?? ""} />
      </label>
      <label className="label">
        国家或地区
        <input
          className="input"
          name="region"
          placeholder="如 美国 · 加州"
          maxLength={64}
          defaultValue={r?.region ?? ""}
        />
      </label>
      <StateField kind="ip" row={row} />
      <label className="label">
        到期日
        <input className="input" type="date" name="expiresOn" defaultValue={r?.expiresOn ?? ""} />
      </label>
      <label className="label ops-span">
        备注或风险原因
        <textarea
          className="input"
          name="note"
          placeholder="可填写异常时间与处理进度，请勿填写凭据"
          maxLength={320}
          rows={3}
          defaultValue={r?.note ?? ""}
        />
      </label>
      <details className="ops-group ops-span" open={!!(r?.host || r?.port || r?.protocol)}>
        <summary>
          代理连接信息 <span>选填</span>
        </summary>
        <div className="ops-fields ops-padded">
          <label className="label ops-span">
            代理主机
            <input
              className="input"
              name="host"
              defaultValue={r?.host ?? ""}
              placeholder="仅域名或 IP，不含账号密码"
            />
          </label>
          <label className="label">
            协议
            <select className="input" name="protocol" defaultValue={r?.protocol ?? ""}>
              <option value="">未记录</option>
              {["HTTP", "HTTPS", "SOCKS5", "VPN", "OTHER"].map((v) => (
                <option key={v} value={v}>
                  {v === "OTHER" ? "其他" : v}
                </option>
              ))}
            </select>
          </label>
          <label className="label">
            端口
            <input
              className="input"
              type="number"
              name="port"
              min={1}
              max={65535}
              defaultValue={r?.port ?? ""}
            />
          </label>
        </div>
      </details>
      <p className="ops-copy ops-span">标为风险后会停止新关联，原有关系和订单保持不变。</p>
    </>
  );
}
function PhoneFields({ row }: Fields) {
  const r = row?.kind === "phone" ? row : null;
  return (
    <>
      {!r ? (
        <label className="label ops-span">
          国际手机号
          <input
            className="input"
            name="number"
            type="tel"
            placeholder="+1 202 555 0100"
            maxLength={32}
            required
          />
          <span className="ops-field-hint">从 + 和国家区号开始填写。完整号码仅在授权查看时显示。</span>
        </label>
      ) : (
        <p className="ops-info ops-span">当前号码尾号 {r.lastFour}，换号请新建记录并更新账号关联。</p>
      )}
      <label className="label">
        号码名称
        <input
          className="input"
          name="label"
          required
          maxLength={64}
          placeholder="如 主卡 01"
          defaultValue={r?.label}
        />
      </label>
      <label className="label">
        国家或地区
        <input
          className="input"
          name="region"
          required
          maxLength={64}
          placeholder="如 美国"
          defaultValue={r?.region}
        />
      </label>
      <StateField kind="phone" row={row} />
      <label className="label">
        到期日
        <input className="input" type="date" name="expiresOn" defaultValue={r?.expiresOn ?? ""} />
      </label>
    </>
  );
}
function RecoveryFields({ row }: Fields) {
  const r = row?.kind === "recovery" ? row : null;
  const [status, setStatus] = useState(r?.status ?? "PENDING");
  return (
    <>
      <label className="label ops-span">
        辅助邮箱地址
        <input
          className="input"
          name="email"
          type="email"
          defaultValue={r?.email}
          readOnly={!!r}
          required
          maxLength={180}
          placeholder="recovery@example.com"
        />
      </label>
      <label className="label">
        关联上限
        <input
          className="input"
          name="capacity"
          type="number"
          required
          min={1}
          max={1000}
          defaultValue={r?.capacity ?? 5}
        />
      </label>
      <label className="label">
        状态
        <select name="status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
          {options.recovery.map((v) => (
            <option key={v} value={v}>
              {v === "ACTIVE" ? "正常 · 已核验收信" : resourceStates[v]}
            </option>
          ))}
        </select>
      </label>
      <div className="ops-info ops-span">
        建议使用独立收件箱。系统优先推荐已核验、关联较少且未满的邮箱。Gmail 的点号和加号别名共用额度。
      </div>
      {r && (
        <p className="ops-copy ops-span">
          当前关联 {r._count.mailboxes} 个邮箱。调整上限或停用都不会改动已有绑定。
        </p>
      )}
      {status === "ACTIVE" && (
        <label className="ops-span">
          <input required type="checkbox" /> 我已确认这个邮箱可以接收恢复邮件
        </label>
      )}
    </>
  );
}
function CardFields({ row }: Fields) {
  const r = row?.kind === "card" ? row : null;
  return (
    <>
      <p className="ops-info ops-span">仅用来追溯购卡来源。请勿输入完整卡号、安全码或网银密码。</p>
      <label className="label">
        卡片名称
        <input
          className="input"
          name="label"
          required
          maxLength={64}
          placeholder="如 采购卡 01"
          defaultValue={r?.label}
        />
      </label>
      <label className="label">
        发卡机构
        <input className="input" name="issuer" maxLength={64} defaultValue={r?.issuer ?? ""} />
      </label>
      <label className="label">
        卡组织
        <select className="input" name="network" defaultValue={r?.network ?? "Visa"}>
          {["Visa", "Mastercard", "Amex", "UnionPay", "JCB", "Discover", "Other"].map((v) => (
            <option key={v} value={v}>
              {v === "Other" ? "其他" : v}
            </option>
          ))}
        </select>
      </label>
      <label className="label">
        卡片尾号
        <input
          className="input"
          name="lastFour"
          readOnly={!!r}
          required
          pattern="[0-9]{4}"
          maxLength={4}
          inputMode="numeric"
          defaultValue={r?.lastFour}
          placeholder="末四位"
        />
      </label>
      <StateField kind="card" row={row} />
      <label className="label">
        到期月份
        <input
          type="month"
          className="input"
          name="expiresOn"
          defaultValue={r?.expiresOn ?? ""}
          placeholder="YYYY-MM"
        />
      </label>
    </>
  );
}
function GiftFields({ data, row }: Fields & { data: ResourceInventory }) {
  const r = row?.kind === "gift" ? row : null;
  const [currency, setCurrency] = useState(r?.currency ?? "USD");
  const regions: Record<string, string> = {
    US: "USD",
    HK: "HKD",
    JP: "JPY",
    CN: "CNY",
    TW: "TWD",
    GB: "GBP",
    CA: "CAD",
    SG: "SGD",
    IN: "INR",
    TR: "TRY",
    AU: "AUD",
    DE: "EUR",
    FR: "EUR",
  };
  return (
    <>
      {!r && (
        <label className="label ops-span">
          兑换编号
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            required
            name="code"
            minLength={6}
            maxLength={150}
            placeholder="输入编号或兑换码"
          />
          <span className="ops-field-hint">
            加密保存，忽略大小写、空格和短横线。列表只显示末四位和库存编号。
          </span>
        </label>
      )}
      <label className="label">
        商店地区
        <input
          name="region"
          className="input"
          defaultValue={r?.region ?? "US"}
          list="gift-regions"
          required
          pattern="[a-zA-Z]{2}"
          maxLength={2}
          onChange={(e) => {
            const code = regions[e.target.value.toUpperCase()];
            if (code) setCurrency(code);
          }}
        />
      </label>
      <datalist id="gift-regions">
        {Object.keys(regions).map((k) => (
          <option key={k}>{k}</option>
        ))}
      </datalist>
      <StateField kind="gift" row={row} />
      <label className="label">
        礼品卡面额
        <input
          className="input"
          name="amount"
          required
          inputMode="decimal"
          placeholder="25.00"
          maxLength={17}
          defaultValue={r?.amount}
        />
      </label>
      <label className="label">
        面额币种
        <input
          className="input"
          name="currency"
          required
          maxLength={3}
          list="gift-currencies"
          value={currency}
          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
        />
      </label>
      <CurrencyCodes id="gift-currencies" />
      <label className="label">
        购卡信用卡
        <select name="fundingCardId" className="input" defaultValue={r?.fundingCard?.id ?? ""}>
          <option value="">未记录</option>
          {data.cards.map((c) => (
            <option key={c.id} value={c.id} disabled={c.status !== "ACTIVE" && c.id !== r?.fundingCard?.id}>
              {c.label} · {c.lastFour} {c.status === "ACTIVE" ? "" : resourceStates[c.status]}
            </option>
          ))}
        </select>
        {!data.cards.length && (
          <a
            href={resourceUrl("card") + "&tab=new"}
            className="text-link ops-field-hint"
            target="_blank"
            rel="noopener"
          >
            先登记信用卡 ↗
          </a>
        )}
      </label>
      <label className="label">
        购买日期
        <input
          className="input"
          type="date"
          name="purchasedOn"
          required
          max={businessDate()}
          defaultValue={r?.purchasedOn ?? businessDate()}
        />
      </label>
      <label className="label">
        实付金额
        <input
          name="cost"
          className="input"
          inputMode="decimal"
          maxLength={17}
          defaultValue={r?.cost ?? ""}
          placeholder="选填"
        />
      </label>
      <label className="label">
        实付币种
        <input
          name="costCurrency"
          className="input"
          placeholder="如 CNY"
          maxLength={3}
          list="gift-currencies"
          defaultValue={r?.costCurrency ?? ""}
        />
      </label>
      <p className="ops-copy ops-span">登记只记录库存。确认兑换后才会计入苹果账号余额。</p>
    </>
  );
}
export function ResourceEditor({ data, save, close, busy }: Props) {
  const { kind, selected: row } = data;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {
      op: kind + (row ? ".edit" : ".create"),
      ...(row ? { id: row.id, version: row.version } : {}),
    };
    for (const [name, value] of fields.entries()) {
      if (row && ["address", "email", "lastFour"].includes(name)) continue;
      const text = String(value).trim();
      body[name] = text ? (["port", "capacity"].includes(name) ? Number(text) : text) : null;
    }
    save(body as Mutation);
  }
  return (
    <form className="stack" onSubmit={submit} method="post" autoComplete="off">
      <fieldset className="ops-fields" disabled={busy}>
        {kind === "ip" && <IpFields row={row} />}
        {kind === "phone" && <PhoneFields row={row} />}
        {kind === "recovery" && <RecoveryFields row={row} />}
        {kind === "card" && <CardFields row={row} />}
        {kind === "gift" && <GiftFields row={row} data={data} />}
      </fieldset>
      <footer className="ops-foot">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>
          取消
        </button>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          <Icon name="check" />
          {busy ? "保存中…" : row ? "保存修改" : "保存" + resourceNames[kind]}
        </button>
      </footer>
    </form>
  );
}
export function Redeem({ data, save, busy, close }: Props) {
  const row = data.selected;
  const [mode, setMode] = useState<"CREDIT" | "HISTORY">("CREDIT");
  const [accountId, choose] = useState("");
  const [time, setTime] = useState("");
  useEffect(() => {
    const now = new Date();
    setTime(new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
  }, []);
  if (!row || row.kind !== "gift" || row.status !== "AVAILABLE")
    return <p className="ops-warn">该礼品卡当前不能登记兑换。</p>;
  const account = data.accounts.find((a) => a.id === accountId);
  const eligible = data.accounts.filter((a) =>
    mode === "CREDIT" ? a.status === "ACTIVE" : a.balance !== null,
  );
  const credit = mode === "CREDIT";
  return (
    <form
      className="stack"
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        if (!account || busy) return;
        save({
          op: "gift.redeem",
          id: row.id,
          version: row.version,
          mode,
          accountId,
          accountVersion: account.updatedAt.toISOString(),
          redeemedAt: new Date(time).toISOString(),
        });
      }}
    >
      <div className="ops-facts">
        <div>
          <div className="ops-copy">
            {row.stockNo} · 尾号 {row.lastFour}
          </div>
          <strong>{row.region} 区礼品卡</strong>
        </div>
        <div>
          <div className="ops-copy">面额</div>
          <strong>
            {row.amount} {row.currency}
          </strong>
        </div>
      </div>
      <label className="label">
        登记方式
        <select
          className="input"
          value={mode}
          onChange={(event) => {
            setMode(event.target.value === "HISTORY" ? "HISTORY" : "CREDIT");
            choose("");
          }}
        >
          <option value="CREDIT">登记兑换并增加余额</option>
          <option value="HISTORY">仅补历史记录，余额已包含这笔充值</option>
        </select>
      </label>
      <label className="label">
        兑换到苹果账号
        <select className="input" required value={accountId} onChange={(e) => choose(e.target.value)}>
          <option value="">选择同地区、同币种的账号</option>
          {eligible.map((a) => (
            <option key={a.id} value={a.id}>
              {a.email} · {a.balance ?? "未记余额"} {a.currency ?? ""}
            </option>
          ))}
        </select>
      </label>
      {!eligible.length && (
        <p className="ops-warn">
          没有匹配的苹果账号。请检查商店地区、币种以及{credit ? "账号状态是否正常" : "是否已登记余额"}。{" "}
          <Link className="text-link" href="/admin/payment-accounts">
            查看账号
          </Link>
        </p>
      )}
      <label className="label">
        实际兑换时间（本地时间）
        <input
          type="datetime-local"
          className="input"
          required
          value={time}
          onChange={(e) => setTime(e.target.value)}
        />
      </label>
      {account && (
        <p className="ops-info">
          {account.email} · 当前余额 {account.balance ?? "0"} {row.currency}
          {credit ? "，本次增加 " + row.amount + " " + row.currency : "，不改变余额"}
        </p>
      )}
      <p className="ops-warn">仅在测试站记账，不会向 Apple 提交兑换。登记后不能重复使用。</p>
      <label key={mode + accountId}>
        <input type="checkbox" required />{" "}
        {credit ? "已核对兑换结果，确认这笔充值还未计入余额" : "已核对历史流水，确认无需再次充值"}
      </label>
      <footer className="ops-foot">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>
          取消
        </button>
        <button className="btn btn-primary" disabled={busy || !account}>
          {credit ? "确认登记并入账" : "确认补录，不入账"}
        </button>
      </footer>
    </form>
  );
}

export function BackfillIp({ data, save, busy, close }: Props) {
  const ip = data.selected;
  const [query, search] = useState(""),
    [type, filter] = useState(""),
    [selected, choose] = useState<string[]>([]);
  const key = (r: ResourceInventory["unassigned"][number]) => r.target + "-" + r.id;
  const chosen = data.unassigned.filter((r) => selected.includes(key(r)));
  const results = data.unassigned.filter(
    (r) =>
      (!type || r.target === type) &&
      (r.name + " " + r.hint).toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (ip?.kind !== "ip") return null;
  return (
    <form
      method="post"
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (
          !chosen.length ||
          busy ||
          !confirm("确认将 " + ip.address + " 补录到选中的 " + chosen.length + " 条记录？")
        )
          return;
        save({
          op: "ip.backfill",
          id: ip.id,
          version: ip.version,
          records: chosen.map((r) => ({ target: r.target, id: r.id, updatedAt: r.updatedAt.toISOString() })),
        });
      }}
    >
      <p className="ops-info">
        出口 IP　<strong>{ip.address}</strong> · {resourceStates[effectiveStatus(ip)]}
        <br />
        只显示尚未填写注册 IP 的记录。请选择当时确实使用此出口的账号，已登记的 IP 不会被覆盖。
      </p>
      <div className="ops-fields">
        <input
          type="search"
          aria-label="搜索未登记账号"
          className="input"
          placeholder="搜索账号或批次"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select className="input" aria-label="账号类别" value={type} onChange={(e) => filter(e.target.value)}>
          <option value="">全部类别</option>
          <option value="mailbox">邮箱</option>
          <option value="payment_account">苹果与谷歌账号</option>
          <option value="ai_account">AI 账号</option>
        </select>
      </div>
      {results.length ? (
        <div className="ops-group ops-candidates">
          {results.map((r) => (
            <label key={key(r)} className="ops-list-item">
              <span>
                {r.name}
                <small>{r.hint}</small>
              </span>
              <input
                type="checkbox"
                checked={selected.includes(key(r))}
                disabled={busy || (selected.length >= 50 && !selected.includes(key(r)))}
                onChange={(e) =>
                  choose(e.target.checked ? [...selected, key(r)] : selected.filter((k) => k !== key(r)))
                }
              />
            </label>
          ))}
        </div>
      ) : (
        <p className="muted">{data.unassigned.length ? "没有匹配的账号" : "所有记录都已登记注册 IP"}</p>
      )}
      {selected.length > 0 && (
        <details className="ops-group">
          <summary>核对已选记录 · {chosen.length} / 50</summary>
          {chosen.map((r) => (
            <div className="ops-list-item" key={key(r)}>
              <div>
                {r.name}
                <small>{r.hint}</small>
              </div>
              <button
                className="text-link"
                type="button"
                onClick={() => choose(selected.filter((k) => k !== key(r)))}
              >
                移除
              </button>
            </div>
          ))}
        </details>
      )}
      <footer className="ops-foot">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>
          取消
        </button>
        <button className="btn btn-primary" type="submit" disabled={busy || !selected.length}>
          确认补录 {selected.length} 条
        </button>
      </footer>
    </form>
  );
}

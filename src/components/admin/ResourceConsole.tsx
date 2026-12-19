"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { useClientReady } from "../useClientReady";
import { formatShanghai } from "@/lib/admin-stats";
import type { ResourceInventory, ResourceRow } from "@/lib/operations/inventory";
import type { Mutation } from "@/lib/operations/input";
import {
  effectiveStatus,
  resourceActions,
  resourceNames,
  resourceStates,
  resourceUrl,
  type ResourceKind,
} from "@/lib/operations/shared";
import { Drawer, Status, Empty, sendResource } from "./Controls";
import { Icon } from "./Icon";
import { ResourceEditor, Redeem, BackfillIp } from "./ResourceEditor";

const config = {
  ip: {
    cols: ["出口 IP", "代理信息", "直接注册", "到期日"],
    terms: "出口 IP、代理主机、服务商或地区",
    help: "录入实际出口 IP，便于从一条风险记录查到相关邮箱、支付账号、AI 账号与订单。",
  },
  phone: {
    cols: ["号码名称", "国家或地区", "关联账号", "到期日"],
    terms: "名称、地区或手机尾号",
    help: "使用带国际区号的号码，统一跟踪苹果账号的绑定情况与续期时间。",
  },
  recovery: {
    cols: ["辅助邮箱", "已关联 / 上限", "可新增", "最近核验"],
    terms: "辅助邮箱地址",
    help: "请准备多个独立收件箱，核验收信后再分配给主邮箱。",
  },
  card: {
    cols: ["信用卡", "发卡机构", "购卡记录", "到期月份"],
    terms: "卡名、尾号、卡组织或发卡机构",
    help: "登记用于购买礼品卡的信用卡。只记录尾号，方便核对购卡来源。",
  },
  gift: {
    cols: ["库存编号", "面额", "购卡来源", "兑换去向"],
    terms: "库存编号、尾号、信用卡名或苹果账号",
    help: "先登记礼品卡，再将已兑换的礼品卡关联到苹果账号和余额流水。",
  },
};
const labels: Record<string, string> = { ...resourceStates, ALL: "全部", FULL: "已达上限" };
const registration: ResourceKind[] = ["ip", "phone", "recovery"],
  funding: ResourceKind[] = ["card", "gift"];
const kindStates = (kind: ResourceKind) =>
  kind === "gift"
    ? ["ALL", "AVAILABLE", "REDEEMED", "HOLD", "VOID"]
    : kind === "recovery"
      ? ["ALL", "ACTIVE", "PENDING", "FULL", "RISK", "DISABLED"]
      : ["ALL", "ACTIVE", "RISK", "EXPIRED", "DISABLED"];

function title(r: ResourceRow) {
  switch (r.kind) {
    case "ip":
      return r.address;
    case "phone":
    case "card":
      return r.label + " · " + r.lastFour;
    case "gift":
      return r.stockNo;
    case "recovery":
      return r.email;
  }
}
const time = (d: Date | null) => (d ? formatShanghai(d, "zh") : "—");
const host = (r: Extract<ResourceRow, { kind: "ip" }>) =>
  [r.protocol, r.host, r.port].filter(Boolean).join(" · ") || "—";

function cells(r: ResourceRow): ReactNode[] {
  switch (r.kind) {
    case "ip":
      return [
        r.region ?? "地区待补",
        <>
          {r.provider ?? "—"}
          <small>{host(r)}</small>
        </>,
        <>
          邮箱 {r._count.mailboxes} · 支付 {r._count.payments}
          <small>AI 账号 {r._count.accounts}</small>
        </>,
        r.expiresOn ?? "—",
      ];
    case "phone":
      return ["•••• " + r.lastFour, r.region, r._count.payments + " 个", r.expiresOn ?? "—"];
    case "recovery":
      return [
        r.verifiedAt ? "已记录收信核验" : "尚未核验",
        <>
          <span>
            {r._count.mailboxes} / {r.capacity}
          </span>
          <progress
            max={r.capacity}
            value={Math.min(r.capacity, r._count.mailboxes)}
            aria-label="已占用比例"
          />
        </>,
        r.status === "ACTIVE" ? Math.max(0, r.capacity - r._count.mailboxes) + " 个" : "暂停分配",
        time(r.verifiedAt),
      ];
    case "card":
      return [
        r.network + " · •••• " + r.lastFour,
        r.issuer ?? "—",
        r._count.giftCards + " 张",
        r.expiresOn ?? "—",
      ];
    case "gift":
      return [
        "尾号 " + r.lastFour + " · " + r.purchasedOn,
        <>
          <strong>
            {r.amount} {r.currency}
          </strong>
          <small>{r.region} 区</small>
        </>,
        <>
          {r.fundingCard ? (
            <Link className="text-link" href={resourceUrl("card", r.fundingCard.id)}>
              {r.fundingCard.label} · {r.fundingCard.lastFour}
            </Link>
          ) : (
            "未记录"
          )}
          {r.cost && (
            <small>
              实付 {r.cost} {r.costCurrency}
            </small>
          )}
        </>,
        r.account ? (
          <>
            <Link className="text-link" href={"/admin/payment-accounts?tab=ledger&item=" + r.account.id}>
              {r.account.email}
            </Link>
            <small>
              {time(r.redeemedAt)} · {r.entryId ? "已入账" : "历史补录"}
            </small>
          </>
        ) : (
          "—"
        ),
      ];
  }
}

function Secret({ row: r }: { row: ResourceRow }) {
  const [value, set] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const seq = useRef(0);
  useEffect(() => {
    if (!value) return;
    const hide = () => set("");
    const timeout = window.setTimeout(hide, 30000);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [value]);
  if (r.kind !== "phone" && (r.kind !== "gift" || r.status !== "AVAILABLE")) return null;
  const label = r.kind === "phone" ? "完整号码" : "兑换编号";
  return (
    <div className="stack">
      <div className="ops-spread">
        <button
          type="button"
          className="text-link"
          disabled={busy}
          onClick={async () => {
            if (value) {
              set("");
              return;
            }
            const request = ++seq.current;
            wait(true);
            fail("");
            try {
              const res = await sendResource<{ value: string }>({
                op: r.kind === "phone" ? "phone.reveal" : "gift.reveal",
                id: r.id,
              });
              if (request === seq.current && !document.hidden) set(res.value);
            } catch (e) {
              fail(e instanceof Error ? e.message : "查看失败");
            } finally {
              wait(false);
            }
          }}
        >
          {value ? "隐藏" : busy ? "读取中…" : "查看" + label}
        </button>
        <small className="muted">查看会留痕，30 秒后隐藏</small>
      </div>
      {value && (
        <div className="ops-secret">
          <code>{value}</code>
        </div>
      )}
      {error && (
        <p className="ops-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Details({
  row: r,
  data: d,
  open,
}: {
  row: ResourceRow;
  data: ResourceInventory;
  open: (tab: string, id: string) => void;
}) {
  const cols = config[r.kind].cols,
    values = cells(r),
    total = d.groups.reduce((n, g) => n + g.rows.length, 0);
  const [query, search] = useState(""),
    [group, choose] = useState("");
  const filtered = d.groups
    .filter((g) => !group || g.title === group)
    .map((g) => ({
      ...g,
      rows: g.rows.filter((row) =>
        (row.name + " " + row.hint).toLowerCase().includes(query.trim().toLowerCase()),
      ),
    }));
  return (
    <>
      <div className="ops-spread">
        <Status value={effectiveStatus(r)} />
        <div className="ops-bar">
          {r.kind === "ip" && (
            <button className="btn btn-secondary" onClick={() => open("backfill", r.id)}>
              补录关联账号
            </button>
          )}
          {r.status !== "REDEEMED" && (
            <button className="btn btn-secondary" onClick={() => open("edit", r.id)}>
              编辑资料
            </button>
          )}
          {r.kind === "gift" && r.status === "AVAILABLE" && (
            <button className="btn btn-primary" onClick={() => open("redeem", r.id)}>
              登记兑换
            </button>
          )}
        </div>
      </div>
      <dl className="ops-facts">
        {cols.map((c, i) => (
          <div key={c}>
            <dt>
              {i === 0
                ? {
                    ip: "地区",
                    gift: "编号尾号与购买日期",
                    phone: "号码尾号",
                    card: "卡组织与尾号",
                    recovery: "收信核验",
                  }[r.kind]
                : c}
            </dt>
            <dd>{values[i]}</dd>
          </div>
        ))}
        {r.kind === "ip" && r.note && (
          <div className="ops-span">
            <dt>备注或风险原因</dt>
            <dd>{r.note}</dd>
          </div>
        )}
      </dl>
      <Secret row={r} />
      {r.kind === "ip" && r.status === "RISK" && (
        <p className="ops-error">
          该 IP 已停止新关联。请优先核对直接注册的账号，再检查下方关联服务与已售订单。
        </p>
      )}
      {r.kind === "recovery" && (
        <p className="ops-info">
          辅助邮箱变更需要先到邮箱服务商完成设置，再逐个编辑下方主邮箱。停用这条记录会停止新分配。
        </p>
      )}
      <div>
        <h3 className="ops-subtitle">{r.kind === "ip" ? "影响范围" : "关联记录"}</h3>
        {r.kind === "ip" && <p className="ops-copy">含直接注册与间接关联，具体来源见每条记录。</p>}
      </div>
      {d.groups.filter((g) => g.rows.length).length > 1 && (
        <div className="ops-segments" role="group" aria-label="关联类型">
          <button type="button" aria-pressed={!group} onClick={() => choose("")}>
            全部 {total}
          </button>
          {d.groups.map(
            (g) =>
              g.rows.length > 0 && (
                <button
                  key={g.title}
                  type="button"
                  aria-pressed={group === g.title}
                  onClick={() => choose(g.title === group ? "" : g.title)}
                >
                  {g.title} {g.rows.length}
                </button>
              ),
          )}
        </div>
      )}
      {total > 6 && (
        <input
          className="input"
          type="search"
          placeholder="搜索关联账号、平台或订单号"
          aria-label="搜索关联记录"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      {!filtered.some((g) => g.rows.length > 0) && (
        <p className="muted">{total ? "没有匹配项" : "暂无关联记录"}</p>
      )}
      {filtered.map(
        (g) =>
          g.rows.length > 0 && (
            <details key={g.title + group} open className="ops-group">
              <summary>
                {g.title} <span>· {g.rows.length}</span>
              </summary>
              {g.rows.map((a) => (
                <Link key={a.href} href={a.href} prefetch={false}>
                  <div>
                    <strong>{a.name}</strong>
                    <small>{a.hint}</small>
                  </div>
                  <Icon name="next" size={16} />
                </Link>
              ))}
            </details>
          ),
      )}
      <details className="ops-group">
        <summary>
          操作记录 <span>· 最近 {d.history.length} 条</span>
        </summary>
        {d.history.map((h) => (
          <div key={h.id} className="ops-list-item">
            <div>
              {resourceActions[h.action] ?? h.action} {h.status && "· " + resourceStates[h.status]}
              <small>
                {time(h.createdAt)} · {h.actorEmail}
              </small>
            </div>
          </div>
        ))}
      </details>
    </>
  );
}

function Insights({ data: d }: { data: ResourceInventory }) {
  if (d.kind === "gift" && d.balances.length)
    return (
      <div className="ops-box ops-padded ops-bar">
        <span className="muted">待兑换总额</span>
        {d.balances.map((b) => (
          <strong key={b}>{b}</strong>
        ))}
      </div>
    );
  if (d.kind !== "recovery") return null;
  const { linked, capacity, maxUsage } = d.recovery;
  const single = linked > 1 && linked === maxUsage;
  return (
    <div className={single || !capacity ? "ops-warn" : "ops-info"}>
      <b>可再分配 {capacity} 个主邮箱</b>　
      {linked > 0
        ? "单个收件箱最多关联 " + maxUsage + " 个，占比 " + Math.round((maxUsage / linked) * 100) + "%。"
        : ""}
      {single
        ? "现有主邮箱集中在同一收件箱，请核验其他独立邮箱并逐步迁移。"
        : "优先使用已核验、关联较少的独立收件箱。"}
    </div>
  );
}

export function ResourceConsole({ data }: { data: ResourceInventory }) {
  const router = useRouter(),
    params = useSearchParams();
  const ready = useClientReady();
  const [d, setInventory] = useState(data);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);
  const [posting, wait] = useState(false),
    [pending, loading] = useState(false),
    [error, fail] = useState(""),
    [notice, tell] = useState("");
  const { kind, selected: r, tab } = d,
    info = config[kind],
    name = resourceNames[kind],
    busy = posting || pending || !ready;
  const isFunding = funding.includes(kind),
    isNew = tab === "new",
    editing = tab === "edit" && r?.status !== "REDEEMED";
  function href(changes: Record<string, string>) {
    const q = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes))
      if (v) q.set(k, v);
      else q.delete(k);
    return (isFunding ? "/admin/funding" : "/admin/resources") + "?" + q;
  }
  async function open(view = "", id = "", message = "") {
    activeRequest.current?.abort();
    fail("");
    tell("");
    const url = href({ tab: view, item: id, rev: "" });
    // Keep the filtered list and drawer in the same snapshot. Dismiss locally
    // and ignore responses superseded by newer actions.
    if (!view || (view === "new" && kind !== "gift")) {
      setInventory({
        ...d,
        tab: view,
        selected: undefined,
        history: [],
        groups: [],
        accounts: [],
        cards: [],
        unassigned: [],
      });
      window.history.replaceState(null, "", url);
      loading(false);
      return;
    }
    const controller = new AbortController();
    activeRequest.current = controller;
    loading(true);
    try {
      const query = new URL(url, window.location.href).searchParams;
      query.set("inventory", kind);
      const response = await fetch("/api/admin/resources?" + query, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("读取失败，请刷新后重试");
      const next: ResourceInventory = JSON.parse(await response.text(), (key, value) =>
        typeof value === "string" &&
        ["updatedAt", "createdAt", "deliveredAt", "verifiedAt", "redeemedAt"].includes(key)
          ? new Date(value)
          : value,
      );
      if (controller.signal.aborted) return;
      if (next.kind !== kind || (id && next.selected?.id !== id)) throw new Error("记录已变更，请刷新");
      setInventory(next);
      tell(message);
      window.history.replaceState(null, "", url);
    } catch (e) {
      if (controller.signal.aborted) return;
      if (message) {
        // Never leave a submit-ready stale form after a committed write.
        window.location.replace(url);
        return;
      }
      fail(e instanceof Error ? e.message : "读取失败，请刷新");
    } finally {
      if (!controller.signal.aborted) loading(false);
    }
  }
  async function save(body: Mutation) {
    if (busy) return;
    wait(true);
    fail("");
    tell("");
    try {
      const result = await sendResource(body);
      await open(
        "detail",
        result.id,
        body.op === "gift.redeem"
          ? body.mode === "CREDIT"
            ? "已登记兑换，苹果余额及流水已更新"
            : "已补录历史兑换，余额未变动"
          : body.op === "ip.backfill"
            ? "已补录 " + body.records.length + " 条注册 IP"
            : "已保存",
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : "保存失败");
    } finally {
      wait(false);
    }
  }
  const filter = (key: string) =>
    href({ status: key === "ALL" ? "" : key, page: "", item: "", tab: "", rev: "" });
  const actions = (row: ResourceRow) => (
    <div className="ops-actions">
      {row.kind === "gift" && row.status === "AVAILABLE" ? (
        <button className="text-link" onClick={() => open("redeem", row.id)}>
          登记兑换
        </button>
      ) : (
        <button className="text-link" onClick={() => open("detail", row.id)}>
          {row.kind === "ip" ? "查关联" : "详情"}
        </button>
      )}
      {row.status !== "REDEEMED" && (
        <button className="text-link" onClick={() => open("edit", row.id)}>
          编辑
        </button>
      )}
    </div>
  );
  return (
    <div className="stack ops-inventory">
      <div className="ops-heading">
        <div>
          <h1 className="page-title">{isFunding ? "购卡与兑换" : "注册资源"}</h1>
          <p>
            {isFunding
              ? "从信用卡购入礼品卡，核对兑换去向和苹果余额。"
              : "统一管理注册时用到的 IP、手机号和辅助邮箱。"}
          </p>
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => open("new")}>
          <Icon name="plus" />
          {kind === "gift" ? "礼品卡入库" : "新增" + name}
        </button>
      </div>
      <nav className="ops-tabs" aria-label={isFunding ? "购卡与兑换" : "注册资源"}>
        {(isFunding ? funding : registration).map((k) => (
          <Link key={k} href={resourceUrl(k)} aria-current={k === kind ? "page" : undefined}>
            <Icon name={k} size={17} />
            {resourceNames[k]}
          </Link>
        ))}
      </nav>
      <div className="ops-metrics">
        {kindStates(kind).map((k) => (
          <Link
            key={k}
            href={filter(k)}
            scroll={false}
            aria-current={(d.status || "ALL") === k ? "page" : undefined}
            className={k === "RISK" && d.counts[k] ? "ops-impact" : ""}
          >
            {labels[k]}
            <strong>{d.counts[k] ?? 0}</strong>
          </Link>
        ))}
      </div>
      <Insights data={d} />
      {!r && !isNew && error && (
        <p className="ops-error" role="alert">
          {error}
        </p>
      )}
      {!r && !isNew && pending && (
        <p className="ops-info" role="status">
          正在读取资料…
        </p>
      )}
      <div className="ops-box">
        <form key={kind + d.query + d.status} className="ops-filter" method="get">
          <input type="hidden" name="kind" value={kind} />
          <input
            type="search"
            className="input"
            name="q"
            maxLength={90}
            aria-label={"搜索" + name}
            placeholder={"搜索" + info.terms}
            defaultValue={d.query}
          />
          <select name="status" className="input" defaultValue={d.status} aria-label="筛选状态">
            {kindStates(kind).map((k) => (
              <option value={k === "ALL" ? "" : k} key={k}>
                {k === "ALL" ? "全部状态" : labels[k]}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" type="submit">
            <Icon name="search" size={16} />
            搜索
          </button>
          <Link className="text-link" href={resourceUrl(kind)}>
            重置
          </Link>
        </form>
        {d.rows.length > 0 ? (
          <table className="ops-table">
            <thead>
              <tr>
                {[...info.cols, "状态", "操作"].map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.rows.map((row) => {
                const fields = cells(row);
                return (
                  <tr key={row.id}>
                    <td>
                      <button className="ops-title-link" onClick={() => open("detail", row.id)}>
                        {title(row)}
                      </button>
                      <small>{fields[0]}</small>
                    </td>
                    {fields.slice(1).map((v, i) => (
                      <td key={i} data-label={info.cols[i + 1]}>
                        {v}
                      </td>
                    ))}
                    <td data-label="状态">
                      <Status value={effectiveStatus(row)} />
                    </td>
                    <td>{actions(row)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Empty
            icon={kind}
            title={d.counts.ALL ? "没有匹配的记录" : "还没有" + name}
            description={d.counts.ALL ? "请尝试其他关键词或清除筛选。" : info.help}
          >
            {d.counts.ALL ? (
              <Link href={resourceUrl(kind)} className="btn btn-secondary">
                清除筛选
              </Link>
            ) : (
              <button className="btn btn-secondary" onClick={() => open("new")}>
                登记第一条记录
              </button>
            )}
          </Empty>
        )}
        <footer className="ops-pages">
          <span>共 {d.count} 条</span>
          <button
            className="btn btn-secondary"
            disabled={d.page <= 1}
            onClick={() => router.push(href({ page: String(d.page - 1) }))}
          >
            上一页
          </button>
          <span>
            {d.page} / {d.totalPages}
          </span>
          <button
            className="btn btn-secondary"
            disabled={d.page >= d.totalPages}
            onClick={() => router.push(href({ page: String(d.page + 1) }))}
          >
            下一页
          </button>
        </footer>
      </div>
      {(r || isNew) && (
        <Drawer
          key={kind + tab + r?.id + r?.version}
          title={
            isNew
              ? "新增" + name
              : editing
                ? "编辑" + name
                : tab === "redeem"
                  ? "登记兑换"
                  : tab === "backfill"
                    ? "补录关联账号"
                    : title(r!)
          }
          close={() => open()}
          busy={busy}
        >
          {error && (
            <p role="alert" className="ops-error">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="ops-ok">
              {notice}
            </p>
          )}
          {isNew || editing ? (
            <ResourceEditor data={d} save={save} close={() => open(r ? "detail" : "", r?.id)} busy={busy} />
          ) : tab === "backfill" && r?.kind === "ip" ? (
            <BackfillIp data={d} save={save} close={() => open("detail", r.id)} busy={busy} />
          ) : tab === "redeem" ? (
            <Redeem data={d} save={save} close={() => open("detail", r?.id)} busy={busy} />
          ) : (
            <Details data={d} row={r!} open={open} />
          )}
        </Drawer>
      )}
    </div>
  );
}

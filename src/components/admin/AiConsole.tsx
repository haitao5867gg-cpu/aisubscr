"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { AdminAiAccountInventoryData } from "@/lib/admin-ai-account-inventory";
import { formatShanghai } from "@/lib/admin-stats";
import { businessDate, effectiveStatus, resourceUrl } from "@/lib/operations/shared";
import { paymentAccountRequest } from "@/lib/payment-account-client";
import { useDict, useLocale } from "../LocaleProvider";
import { AdminAiAccountActions, AdminAiAccountCreate } from "../AdminAiAccountControls";
import { Icon } from "./Icon";
import { Drawer, Empty } from "./Controls";
import { IpLink, IpCorrection } from "./Registration";

type Data = AdminAiAccountInventoryData;
type Account = Data["accounts"][number];
type Reload = () => Promise<void>;
function Subscription({ a, refresh }: { a: Account; refresh: Reload }) {
  const p = a.profile!;
  const [posting, wait] = useState(false),
    [error, fail] = useState(""),
    [saved, done] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    wait(true);
    fail("");
    done(false);
    try {
      await paymentAccountRequest("/api/admin/ai-accounts/" + a.id, "保存失败", "PATCH", {
        updatedAt: p.updatedAt,
        subscriptionStartsOn: data.get("start") || null,
        subscriptionEndsOn: data.get("end") || null,
      });
      await refresh();
      done(true);
    } catch (e) {
      fail(e instanceof Error ? e.message : "保存失败");
    } finally {
      wait(false);
    }
  }
  return (
    <form method="post" className="stack" onSubmit={save} onChange={() => done(false)}>
      <div className="ops-fields" key={p.subscriptionStartsOn + "-" + p.subscriptionEndsOn}>
        <label className="label">
          订阅开通日
          <input className="input" type="date" name="start" defaultValue={p.subscriptionStartsOn ?? ""} />
        </label>
        <label className="label">
          平台订阅到期日
          <input className="input" type="date" name="end" defaultValue={p.subscriptionEndsOn ?? ""} />
        </label>
      </div>
      <div className="ops-spread">
        <small className="muted">修改后不影响客户订单的服务期限。</small>
        <button className="btn btn-secondary" disabled={posting}>
          保存订阅日期
        </button>
      </div>
      {saved && (
        <p className="ops-ok" role="status">
          订阅日期已保存
        </p>
      )}
      {error && (
        <p className="ops-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
function indicators(a: Account) {
  const p = a.profile;
  if (!p) return [];
  const pay = a.paymentAccount;
  return [
    p.subscriptionEndsOn && p.subscriptionEndsOn < businessDate() ? "订阅已到期" : null,
    p.mailbox && p.mailbox.health !== "ACTIVE" ? "邮箱异常" : null,
    p.mailbox?.recoveryInbox && p.mailbox.recoveryInbox.status !== "ACTIVE" ? "辅助邮箱待查" : null,
    pay && ["ISSUE", "DISABLED"].includes(pay.status) ? "支付账号异常" : null,
    pay?.phoneLine && effectiveStatus(pay.phoneLine) !== "ACTIVE" ? "手机号异常" : null,
    [pay?.registrationIp, p.mailbox?.registrationIp].some((ip) => ip && effectiveStatus(ip) !== "ACTIVE")
      ? "关联 IP 待查"
      : null,
  ].filter(Boolean);
}
function Stock({ a }: { a: Account }) {
  const m = useDict().admin.aiAccounts;
  const reserved = a.stockStatus === "IN_STOCK" && !!a.orderItemId;
  return (
    <div className="ops-bar">
      <span className="badge badge-example">{reserved ? m.reserveStatus : m.stockStatus[a.stockStatus]}</span>
      <span
        className={
          "badge " +
          (a.checkStatus === "ACTIVE"
            ? "badge-completed"
            : a.checkStatus === "BANNED"
              ? "badge-failed"
              : "badge-pending")
        }
      >
        {m.checkStatus[a.checkStatus]}
      </span>
    </div>
  );
}
function Links({ a, detail = false }: { a: Account; detail?: boolean }) {
  const m = useDict().admin.paymentAccounts;
  const pay = a.paymentAccount,
    p = a.profile;
  return (
    <div className="ops-related">
      {a.mailboxId ? (
        <Link className="text-link" href={"/admin/mailboxes?item=" + a.mailboxId}>
          查看邮箱
        </Link>
      ) : (
        <span className="muted">未关联邮箱</span>
      )}
      {detail && p?.mailbox?.registrationIp && (
        <span>
          邮箱注册 IP <IpLink value={p.mailbox.registrationIp} />
        </span>
      )}
      {detail && p?.mailbox?.recoveryInbox && (
        <Link href={resourceUrl("recovery", p.mailbox.recoveryInbox.id)} className="text-link">
          查看辅助邮箱
        </Link>
      )}
      {pay ? (
        <Link className="text-link" href={"/admin/payment-accounts/" + pay.id}>
          {pay.provider === "APPLE" ? m.providers.APPLE : m.providers.GOOGLE} · {pay.email}
        </Link>
      ) : (
        <Link className="text-link" href="/admin/payment-accounts">
          关联支付账号 ›
        </Link>
      )}
      {detail && pay?.registrationIp && (
        <span>
          支付账号注册 IP <IpLink value={pay.registrationIp} />
        </span>
      )}
      {detail && pay?.phoneLine && (
        <Link className="text-link" href={resourceUrl("phone", pay.phoneLine.id)}>
          查看手机号
        </Link>
      )}
      {a.orderItem && (
        <Link className="text-link" href={"/admin/orders/" + a.orderItem.orderId}>
          查看关联订单 ›
        </Link>
      )}
    </div>
  );
}
function Detail({ a, d, refresh }: { a: Account; d: Data; refresh: Reload }) {
  const alerts = indicators(a);
  return (
    <>
      <div className="ops-spread">
        <strong>{a.platform}</strong>
        <Stock a={a} />
      </div>
      {alerts.length > 0 && <p className="ops-warn">{alerts.join(" · ")}</p>}
      <dl className="ops-facts">
        <div>
          <dt>关联商品</dt>
          <dd>{a.product?.name || "暂无"}</dd>
        </div>
        <div>
          <dt>最近检查</dt>
          <dd>{a.checkedAt ? formatShanghai(new Date(a.checkedAt)) : "尚未检查"}</dd>
        </div>
        <div className="ops-span">
          <dt>关联服务</dt>
          <dd>
            <Links a={a} detail />
          </dd>
        </div>
      </dl>
      <h3 className="ops-subtitle">注册与订阅</h3>
      {a.profile && (
        <>
          <IpCorrection record={a.profile} target="ai_account" onSaved={refresh} />
          <Subscription a={a} refresh={refresh} />
        </>
      )}
      <h3 className="ops-subtitle">检查与库存</h3>
      {(a.orderItem || a.mailboxId) && <p className="ops-copy">库存由关联邮箱或订单管理。</p>}
      <AdminAiAccountActions
        account={{
          id: a.id,
          stockStatus: a.stockStatus,
          checkStatus: a.checkStatus,
          productId: a.productId,
          allocated: !!a.orderItemId,
          mailboxLinked: !!a.mailboxId,
        }}
        products={d.products}
        onSaved={refresh}
      />
    </>
  );
}
export function AiConsole({ data: d, refresh }: { data: Data; refresh: Reload }) {
  const t = useDict(),
    locale = useLocale(),
    m = t.admin.aiAccounts,
    router = useRouter();
  const [view, open] = useState(d.item),
    [notice, tell] = useState("");
  const current = d.accounts.find((a) => a.id === view);
  const total = (key: "IN_STOCK" | "ACTIVE" | "UNKNOWN" | "BANNED" | "SOLD" | "RESERVED") =>
    d.platforms.reduce((n, [, g]) => n + g[key], 0);
  const root = "/admin/ai-accounts";
  const metrics = [
    ["", "全部账号", total("IN_STOCK") + total("SOLD") + total("RESERVED")],
    ["IN_STOCK", m.stockStatus.IN_STOCK, total("IN_STOCK")],
    ["UNKNOWN", m.waiting, total("UNKNOWN")],
    ["BANNED", m.blocked, total("BANNED")],
    ["RESERVED", m.reserveStatus, total("RESERVED")],
    ["SOLD", m.stockStatus.SOLD, total("SOLD")],
  ] as const;
  const filter = (key: string) =>
    !key
      ? root
      : key === "UNKNOWN" || key === "BANNED"
        ? root + "?stock=IN_STOCK&check=" + key
        : root + "?stock=" + key;
  function close() {
    open("");
    if (d.item) router.replace(root, { scroll: false });
  }
  function newAccount() {
    tell("");
    open("new");
  }
  const filters = (
    <form className="ops-filter" method="get" key={d.requestQuery}>
      <input
        type="search"
        className="input"
        name="q"
        placeholder="搜索账号、商品、IP 或支付账号"
        defaultValue={d.query}
        aria-label={m.filterRef}
      />
      <select className="input" aria-label={m.platform} name="platform" defaultValue={d.platform}>
        <option value="">{m.allPlatforms}</option>
        {d.platforms.map(([key, item]) => (
          <option key={key} value={key}>
            {item.platform}
          </option>
        ))}
      </select>
      <select className="input" aria-label={m.stock} name="stock" defaultValue={d.stockFilter}>
        <option value="">{m.allStock}</option>
        <option value="RESERVED">{m.reserveStatus}</option>
        {Object.entries(m.stockStatus).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <select className="input" aria-label={m.check} name="check" defaultValue={d.checkFilter}>
        <option value="">{m.allChecks}</option>
        {Object.entries(m.checkStatus).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-primary">
        {t.admin.searchAction}
      </button>
      <Link className="text-link" href={root}>
        重置
      </Link>
    </form>
  );
  return (
    <div className="stack ops-inventory">
      <div className="ops-heading">
        <div>
          <h1 className="page-title">{m.title}</h1>
          <p>查看平台订阅、注册来源、检查结果和库存去向。</p>
        </div>
        <button className="btn btn-primary" onClick={newAccount}>
          <Icon name="plus" />
          {m.newAccount}
        </button>
      </div>
      <div className="ops-metrics">
        {metrics.map(([key, name, n]) => (
          <Link
            key={key}
            href={filter(key)}
            scroll={false}
            aria-current={(d.checkFilter || d.stockFilter) === key ? "page" : undefined}
            className={key === "BANNED" && n ? "ops-impact" : ""}
          >
            {name}
            <strong>{n}</strong>
          </Link>
        ))}
      </div>
      {d.platforms.length > 0 && (
        <details className="ops-box ops-padded">
          <summary>按平台看库存 · 共 {d.platforms.length} 个平台</summary>
          {d.platforms.map(([key, s]) => (
            <div key={key} className="ops-list-item">
              <Link className="text-link" href={root + "?platform=" + encodeURIComponent(key)}>
                {s.platform}
              </Link>
              <span className="muted">
                在库 {s.IN_STOCK} · 可用 {s.ACTIVE} · 待确认 {s.UNKNOWN} · 已封禁 {s.BANNED} · 已预留{" "}
                {s.RESERVED} · 已售 {s.SOLD}
              </span>
            </div>
          ))}
        </details>
      )}
      {notice && (
        <p role="status" className="ops-ok">
          {notice}
        </p>
      )}
      <div className="ops-box">
        {filters}
        {d.accounts.length > 0 ? (
          <div>
            <div className="ops-ai-grid ops-ai-labels">
              <span>平台与账号</span>
              <span>注册 IP / 订阅期限</span>
              <span>关联服务</span>
              <span>库存与检查</span>
              <span>操作</span>
            </div>
            {d.accounts.map((a) => {
              const alerts = indicators(a);
              const p = a.profile;
              return (
                <article className="ops-ai-grid" key={a.id} aria-label={a.accountRef}>
                  <div>
                    <button className="ops-title-link" onClick={() => open(a.id)}>
                      {a.accountRef}
                    </button>
                    <small>
                      {a.platform} · {a.product?.name || m.noProduct}
                    </small>
                  </div>
                  <div>
                    <IpLink value={p?.registrationIp} />
                    <small>{p?.subscriptionEndsOn ? p.subscriptionEndsOn + " 到期" : "到期日待补"}</small>
                  </div>
                  <Links a={a} />
                  <div>
                    <Stock a={a} />
                    <small>
                      {a.checkedAt
                        ? formatShanghai(new Date(a.checkedAt), locale) +
                          " · " +
                          (a.checkSource === "TOOL" ? m.sourceTool : m.sourceAdmin)
                        : m.neverChecked}
                    </small>
                    {alerts.length > 0 && <small className="ops-risk">{alerts.join(" · ")}</small>}
                  </div>
                  <button className="text-link" onClick={() => open(a.id)}>
                    管理
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <Empty
            icon="ai"
            title={d.platforms.length ? "没有匹配的账号" : "还没有 AI 订阅账号"}
            description="先准备邮箱与支付账号，再录入平台和注册资料。"
          >
            {d.platforms.length ? (
              <Link className="text-link" href={root}>
                清除筛选
              </Link>
            ) : (
              <button className="btn btn-secondary" onClick={newAccount}>
                录入第一条账号
              </button>
            )}
          </Empty>
        )}
        <div className="ops-pages">
          <span>共 {d.count} 条</span>
          {d.previousHref && (
            <Link className="btn btn-secondary" href={d.previousHref}>
              上一页
            </Link>
          )}
          {d.page} / {d.totalPages}
          {d.nextHref && (
            <Link className="btn btn-secondary" href={d.nextHref}>
              下一页
            </Link>
          )}
        </div>
      </div>
      <div className="ops-bar ops-copy">
        {d.checkerEnabled ? m.integrationEnabled : m.integrationDisabled}
        <a className="text-link" href="/ai-account-check.openapi.json">
          {m.integration}
        </a>
      </div>
      {view === "new" && (
        <Drawer title={m.newAccount} close={close}>
          <p className="ops-info">录入已注册的账号。填写邮箱地址可关联邮箱库中可用的同名邮箱。</p>
          <AdminAiAccountCreate
            staging
            mailboxes={d.mailboxOptions}
            platforms={[...new Set(["Claude", "GPT", ...d.platforms.map(([, s]) => s.platform)])]}
            products={d.products}
            onSaved={async () => {
              await refresh();
              close();
              tell(t.common.saved);
            }}
          />
        </Drawer>
      )}
      {current && (
        <Drawer title={current.accountRef} close={close}>
          <Detail a={current} d={d} refresh={refresh} />
        </Drawer>
      )}
    </div>
  );
}

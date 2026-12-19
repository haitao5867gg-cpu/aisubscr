"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { PaymentEntry } from "@prisma/client";
import type { listPaymentAccounts, PaymentAccountDetails } from "@/lib/payment-accounts";
import { paymentAccountRequest } from "@/lib/payment-account-client";
import { downloadCsv } from "@/lib/store-files";
import { useDict } from "./LocaleProvider";
import { useStoreText, useStoreRefresh, operationsPath } from "./StoreFields";
import { StoreImport } from "./StoreImport";
import { PaymentAccountForm } from "./PaymentAccountForm";
import { PaymentAccountBindingControl } from "./PaymentAccountBindingControl";
import { IpLink } from "./admin/Registration";
import { effectiveStatus, resourceUrl } from "@/lib/operations/shared";

type Inventory = Awaited<ReturnType<typeof listPaymentAccounts>>;
type Audit = {
  id: string;
  time: Date;
  actor: string;
  action: string;
  before: Record<string, string | undefined>;
  after: Record<string, string | undefined>;
};
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const l = useStoreText();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="storeSheet"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label={l("关闭", "Close")} onClick={close}>
          ×
        </button>
      </header>
      <div className="stack">{children}</div>
    </dialog>
  );
}
const slots = ["CLAUDE", "GPT"] as const;
const reference = (a: PaymentAccountDetails, key: string) =>
  a.bindings.find((b) => b.service === key)?.aiAccount.accountRef;
const version = (a: PaymentAccountDetails) => ({ id: a.id, updatedAt: a.updatedAt });
export function StoreInventory({
  data: d,
  account: a,
  entries,
  history,
}: {
  data: Inventory;
  account: PaymentAccountDetails | null;
  entries: (PaymentEntry & { giftCard: { id: string; stockNo: string } | null })[];
  history: Audit[];
}) {
  const t = useDict(),
    m = t.admin.paymentAccounts,
    l = useStoreText(),
    router = useRouter(),
    params = useSearchParams();
  const refreshStore = useStoreRefresh();
  const get = (key: string) => params.get(key) ?? "";
  const tab = get("tab");
  const [ids, select] = useState<string[]>([]),
    [posting, setPosting] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [refreshing, startRefresh] = useTransition();
  const busy = posting || refreshing;
  const selected = d.accounts.filter((row) => ids.includes(row.id));
  const tabs: Record<string, string> = {
    profile: m.accountDetails,
    bindings: m.bindings,
    ledger: l("资金流水", "Ledger"),
    history: l("操作记录", "Activity"),
  };
  const kinds: Record<string, string> = {
    OPENING: l("期初余额", "Opening"),
    TOPUP: l("充值", "Top-up"),
    SPEND: l("消费", "Spend"),
    REFUND: l("退款", "Refund"),
    ADJUST: l("校正至", "Set balance"),
  };
  const actions: Record<string, string> = {
    create: m.newAccount,
    update: l("修改资料", "Updated"),
    bind: m.bind,
    rebind: m.rebind,
    unbind: m.unbind,
    password_viewed: m.showPassword,
    contacts_viewed: l("查看联系方式", "Viewed contacts"),
    gift: l("礼品卡充值", "Gift card top-up"),
    registration: l("修改注册 IP", "Updated registration IP"),
  };
  const [kind, setKind] = useState("TOPUP");
  function go(values: Record<string, string>, keep = false) {
    const q = new URLSearchParams(params);

    if (!keep) {
      q.delete("page");
      select([]);
    }
    for (const [k, v] of Object.entries(values))
      if (v) q.set(k, v);
      else q.delete(k);
    router.replace("/admin/payment-accounts" + (q.size ? "?" + q.toString() : ""), { scroll: false });
  }
  function open(tab: string, item = "", service = "") {
    setError("");
    setMessage("");
    setKind("TOPUP");
    go({ tab, item, service }, true);
  }
  function done() {
    setError("");
    startRefresh(() => {
      select([]);
      refreshStore(true);
      setMessage(t.common.saved);
    });
  }
  async function submit(payload: object, stay = false) {
    setPosting(true);
    setError("");
    setMessage("");
    try {
      await paymentAccountRequest(operationsPath, t.admin.actionFailed, "POST", payload);
      if (stay) {
        startRefresh(() => {
          refreshStore();
          setMessage(t.common.saved);
        });
      } else done();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.admin.actionFailed);
    } finally {
      setPosting(false);
    }
  }
  const statusOptions = Object.entries(m.statuses).map(([k, v]) => (
    <option value={k} key={k}>
      {v}
    </option>
  ));
  const filter = (name: string, label: string, options: ReactNode) => (
    <select className="input" aria-label={label} name={name} defaultValue={get(name)}>
      <option value="">{label}</option>
      {options}
    </select>
  );
  const sort = (key: string, label: string) => (
    <button
      onClick={() => go({ sort: key, dir: get("sort") === key && get("dir") !== "desc" ? "desc" : "asc" })}
    >
      {label} {get("sort") !== key ? "↕" : get("dir") === "desc" ? "↓" : "↑"}
    </button>
  );
  const all = l("全部账号", "All accounts");
  const balance = (row: PaymentAccountDetails) =>
    row.balance === null ? "—" : row.balance + " " + row.currency;
  const info = (h: Audit) => {
    const changes = ["service", "reference", "status", "region", "balance"].filter(
      (k) => h.before[k] !== h.after[k],
    );
    const value = (v?: string) =>
      v ? (Object.hasOwn(m.statuses, v) ? m.statuses[v as keyof typeof m.statuses] : v) : "—";
    return changes.map((k) => value(h.before[k]) + " → " + value(h.after[k])).join(" · ");
  };
  const notices = (
    <>
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="alert alert-error">
          {error}
        </p>
      )}
    </>
  );
  return (
    <div className="storeAdmin stack">
      <div className="row payment-account-heading">
        <h1 className="page-title">{m.title}</h1>
        <div className="row">
          <button className="btn btn-secondary" onClick={() => open("import")}>
            {l("批量导入", "Import")}
          </button>
          <button className="btn btn-primary" onClick={() => open("new")}>
            ＋ {m.newAccount}
          </button>
        </div>
      </div>
      <section className="storeMetrics">
        {(["ALL", "ACTIVE", "UNKNOWN", "ISSUE", "DISABLED"] as const).map((k) => (
          <button
            key={k}
            data-state={k}
            aria-pressed={(get("status") || "ALL") === k}
            onClick={() => {
              select([]);
              router.replace("/admin/payment-accounts" + (k === "ALL" ? "" : "?status=" + k), {
                scroll: false,
              });
            }}
          >
            {k === "ALL" ? all : m.statuses[k]}
            <strong>{d.counts[k]}</strong>
          </button>
        ))}
        <div>
          {l("总余额", "Total balances")}
          {!d.totals.length && <strong>—</strong>}
          {d.totals.map(([unit, total]) => (
            <button key={unit} onClick={() => go({ currency: unit })}>
              {total} {unit}
            </button>
          ))}
        </div>
      </section>
      <section className="storePanel">
        <nav className="storeTabs">
          {[
            ["", all],
            ["APPLE", "Apple"],
            ["GOOGLE", "Google"],
          ].map(([key, label]) => (
            <button key={key} aria-pressed={get("provider") === key} onClick={() => go({ provider: key })}>
              {label} · {d.counts[key || "ALL"]}
            </button>
          ))}
        </nav>
        <form
          key={params.toString()}
          className="storeFilters"
          onSubmit={(e) => {
            e.preventDefault();
            go(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>);
          }}
        >
          <input
            type="search"
            className="input"
            name="q"
            aria-label={m.email}
            placeholder={l(
              "搜索邮箱、IP、手机尾号、AI 账号或备注",
              "Email, IP, last four digits, AI account or note",
            )}
            defaultValue={d.query}
          />
          {filter("status", m.allStatuses, statusOptions)}
          {filter(
            "region",
            l("全部地区", "All regions"),
            d.regions.map((v) => <option key={v}>{v}</option>),
          )}
          <button className="btn btn-primary">{t.admin.searchAction}</button>
          <Link className="text-link" href="/admin/payment-accounts">
            {l("重置", "Reset")}
          </Link>
          <details open={["CLAUDE", "GPT", "currency", "min", "max", "from", "to"].some((k) => get(k))}>
            <summary>{l("更多筛选", "More filters")}</summary>
            <div className="row">
              {[1, 7, 30].map((n) => (
                <button
                  type="button"
                  className="text-link"
                  key={n}
                  onClick={() => {
                    const date = (offset: number) => {
                      const now = new Date();
                      now.setDate(now.getDate() - offset);
                      return new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
                    };
                    go({ from: date(n - 1), to: date(0) });
                  }}
                >
                  {n === 1 ? l("今天", "Today") : l("近" + n + "天", "Last " + n + " days")}
                </button>
              ))}
            </div>
            <div className="storeExtra">
              {slots.map((k) => (
                <label key={k}>
                  {m.services[k]}
                  {filter(
                    k,
                    l("全部", "All"),
                    <>
                      <option value="yes">{l("已绑定", "Linked")}</option>
                      <option value="no">{m.unbound}</option>
                    </>,
                  )}
                </label>
              ))}
              <label>
                {m.balance}
                {filter(
                  "currency",
                  l("全部币种", "All currencies"),
                  d.totals.map(([v]) => <option key={v}>{v}</option>),
                )}
              </label>
              {["min", "max", "from", "to"].map((k, i) => (
                <label key={k}>
                  {
                    [
                      l("最低余额", "Minimum"),
                      l("最高余额", "Maximum"),
                      l("注册起日", "Registered from"),
                      l("注册止日", "Registered to"),
                    ][i]
                  }
                  <input
                    className="input"
                    name={k}
                    type={i < 2 ? "number" : "date"}
                    min={i < 2 ? 0 : undefined}
                    step={i < 2 ? "0.0001" : undefined}
                    defaultValue={get(k)}
                  />
                </label>
              ))}
            </div>
          </details>
        </form>
        {selected.length > 0 && (
          <form
            className="storeBulk"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (
                (f.get("status") || f.get("region")) &&
                confirm(l("确认批量修改", "Apply changes to") + " " + selected.length + "?")
              )
                void submit({
                  op: "batch",
                  rows: selected.map(version),
                  status: f.get("status") || undefined,
                  region: f.get("region") || undefined,
                });
            }}
          >
            <b>
              {l("已选", "Selected")} {selected.length}
            </b>
            <select className="input" name="status" aria-label={m.statusLabel}>
              <option value="">{m.statusLabel}</option>
              {statusOptions}
            </select>
            <input className="input" name="region" maxLength={80} placeholder={m.region} />
            <button className="btn btn-primary" disabled={busy}>
              {t.admin.save}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCsv("store-export", [
                  [
                    "provider",
                    "email",
                    "region",
                    "status",
                    "balance",
                    "currency",
                    "registeredAt",
                    "Claude",
                    "GPT",
                    "cost",
                    "costCurrency",
                    "source",
                    "purchasedAt",
                    "twoFactor",
                  ],
                  ...selected.map((r) =>
                    [
                      r.provider,
                      r.email,
                      r.region,
                      r.status,
                      r.balance,
                      r.currency,
                      r.registeredAt,
                      ...slots.map((k) => reference(r, k)),
                      r.cost,
                      r.costCurrency,
                      r.source,
                      r.purchasedAt,
                      r.twoFactor,
                    ].map((v) => v ?? ""),
                  ),
                ])
              }
            >
              {l("导出", "Export")}
            </button>
            <button type="button" onClick={() => select([])}>
              {l("取消", "Cancel")}
            </button>
          </form>
        )}
        {!tab && notices}
        <div className="storeGrid">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label={l("全选本页", "Select page")}
                    checked={!!d.accounts.length && selected.length === d.accounts.length}
                    onChange={(e) => select(e.target.checked ? d.accounts.map((r) => r.id) : [])}
                  />
                </th>
                <th>{m.email}</th>
                <th>{m.region}</th>
                <th>{sort("balance", m.balance)}</th>
                <th>{m.statusLabel}</th>
                <th>Claude</th>
                <th>GPT</th>
                <th>{sort("registeredAt", m.registrationDate)}</th>
                <th>{l("操作", "Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {d.accounts.map((r) => (
                <tr key={r.id} aria-label={r.email}>
                  <td>
                    <input
                      aria-label={r.email}
                      type="checkbox"
                      checked={ids.includes(r.id)}
                      onChange={(e) =>
                        select(e.target.checked ? [...ids, r.id] : ids.filter((id) => id !== r.id))
                      }
                    />
                  </td>
                  <td>
                    <div className="storeIdentity">
                      <button title={r.email} onClick={() => open("profile", r.id)}>
                        <small>{r.provider === "APPLE" ? "Apple" : "Google"}</small>
                        {r.email}
                      </button>
                      <button
                        title={l("复制邮箱", "Copy email")}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(r.email);
                            setMessage(l("已复制", "Copied"));
                          } catch {
                            setError(t.admin.actionFailed);
                          }
                        }}
                      >
                        ⧉
                      </button>
                      {r.note && <span title={r.note}>✎</span>}
                    </div>
                    <div className="ops-muted">
                      <IpLink value={r.registrationIp} />
                      {r.phoneLine && (
                        <>
                          {" "}
                          ·{" "}
                          <Link
                            className={
                              effectiveStatus(r.phoneLine) === "ACTIVE" ? "text-link" : "text-link ops-risk"
                            }
                            href={resourceUrl("phone", r.phoneLine.id)}
                          >
                            尾号 {r.phoneLine.lastFour}
                            {effectiveStatus(r.phoneLine) !== "ACTIVE" ? " · 待查" : ""}
                          </Link>
                        </>
                      )}
                    </div>
                  </td>
                  <td data-label={m.region}>{r.region ?? "—"}</td>
                  <td data-label={m.balance}>
                    <button onClick={() => open("ledger", r.id)}>{balance(r)}</button>
                  </td>
                  <td data-label={m.statusLabel}>
                    <select
                      className="storeState"
                      aria-label={m.statusLabel}
                      data-state={r.status}
                      disabled={busy}
                      value={r.status}
                      onChange={(e) => submit({ op: "batch", rows: [version(r)], status: e.target.value })}
                    >
                      {statusOptions}
                    </select>
                  </td>
                  {slots.map((k) => (
                    <td key={k} data-label={m.services[k]}>
                      <button
                        className="storeRef"
                        title={reference(r, k)}
                        onClick={() => open("bindings", r.id, k)}
                      >
                        {reference(r, k) ?? "＋ " + m.bind}
                      </button>
                    </td>
                  ))}
                  <td data-label={m.registrationDate}>{r.registeredAt?.replace("T", " ") ?? "—"}</td>
                  <td>
                    <button className="text-link" onClick={() => open("profile", r.id)}>
                      {m.edit}
                    </button>{" "}
                    <select
                      className="storeMenu"
                      aria-label={l("更多操作", "More actions")}
                      value=""
                      onChange={(e) => open(e.target.value, r.id)}
                    >
                      <option disabled value="">
                        •••
                      </option>
                      {Object.entries(tabs).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!d.count && <p className="muted">{t.admin.empty}</p>}
        </div>
        <div className="storePages">
          <span>
            {d.count} {l("条记录", "records")}
          </span>
          <select
            value={d.pageSize}
            aria-label={l("每页条数", "Page size")}
            onChange={(e) => go({ size: e.target.value })}
          >
            {[20, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <button
            disabled={d.page <= 1}
            onClick={() => {
              select([]);
              go({ page: String(d.page - 1) }, true);
            }}
          >
            ‹
          </button>
          {d.page} / {d.totalPages}
          <button
            disabled={d.page >= d.totalPages}
            onClick={() => {
              select([]);
              go({ page: String(d.page + 1) }, true);
            }}
          >
            ›
          </button>
        </div>
      </section>
      {tab && (
        <Modal
          close={() => open("")}
          title={a?.email ?? (tab === "import" ? l("批量导入", "Import") : m.newAccount)}
        >
          {a && (
            <nav className="storeTabs">
              {Object.entries(tabs).map(([k, label]) => (
                <button key={k} aria-pressed={tab === k} onClick={() => open(k, a.id)}>
                  {label}
                </button>
              ))}
            </nav>
          )}
          {notices}
          {tab === "new" && <PaymentAccountForm onCreated={(id) => open("profile", id)} />}
          {tab === "import" && <StoreImport done={done} />}
          {a && tab === "profile" && <PaymentAccountForm account={a} key={a.id} />}
          {a && tab === "bindings" && (
            <>
              {[...slots]
                .sort((x, y) => Number(y === get("service")) - Number(x === get("service")))
                .map((k) => {
                  const current = a.bindings.find((b) => b.service === k)?.aiAccount;
                  return (
                    <PaymentAccountBindingControl
                      key={k + current?.id}
                      current={current}
                      service={k}
                      accountId={a.id}
                    />
                  );
                })}
              <button className="text-link" onClick={() => open("history", a.id)}>
                {m.bindingHistory}
              </button>
            </>
          )}
          {a && tab === "ledger" && (
            <>
              <h3>
                {m.balance} · {balance(a)}
              </h3>
              {a.provider === "APPLE" && (
                <Link className="text-link" href={resourceUrl("gift") + "&status=AVAILABLE"}>
                  从礼品卡登记充值 ›
                </Link>
              )}
              <form
                key={a.updatedAt}
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget),
                    service = f.get("service") || undefined;
                  void submit(
                    {
                      op: "entry",
                      ...version(a),
                      kind,
                      amount: f.get("amount"),
                      currency: f.get("currency"),
                      service,
                      aiId: a.bindings.find((b) => b.service === service)?.aiAccount.id,
                      note: f.get("note"),
                    },
                    true,
                  );
                }}
              >
                <div className="storeExtra">
                  <label>
                    {l("类型", "Type")}
                    <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
                      {Object.entries(kinds)
                        .slice(1)
                        .map(([k, v]) => (
                          <option value={k} key={k}>
                            {v}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    {kind === "ADJUST" ? l("实际余额", "Actual balance") : l("金额", "Amount")}
                    <input className="input" name="amount" inputMode="decimal" required />
                  </label>
                  <label>
                    {m.currency}
                    <input
                      className="input"
                      name="currency"
                      required
                      defaultValue={a.currency ?? ""}
                      readOnly={!!a.currency}
                      maxLength={3}
                    />
                  </label>
                  <label>
                    {m.bindings}
                    <select className="input" name="service">
                      <option value="">—</option>
                      {a.bindings.map((b) => (
                        <option key={b.service} value={b.service}>
                          {b.service} · {b.aiAccount.accountRef}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  {m.note}
                  <input className="input" name="note" maxLength={500} />
                </label>
                <button className="btn btn-primary" disabled={busy}>
                  {l("确认入账", "Post entry")}
                </button>
              </form>
              {entries.map((e) => (
                <article className="storeEvent" key={e.id}>
                  <strong>
                    {kinds[e.kind]} · {e.delta.startsWith("-") ? "" : "+"}
                    {e.delta} {e.currency}
                  </strong>
                  <div>
                    {m.balance} {e.balance} {e.currency}
                  </div>
                  <div>
                    {e.aiRef}{" "}
                    {e.giftCard ? (
                      <Link className="text-link" href={resourceUrl("gift", e.giftCard.id)}>
                        礼品卡 {e.giftCard.stockNo} ›
                      </Link>
                    ) : (
                      e.note
                    )}
                  </div>
                  <small suppressHydrationWarning>
                    {e.createdAt.toLocaleString()} · {e.actorEmail}
                  </small>
                </article>
              ))}
            </>
          )}
          {tab === "history" &&
            history.map((h) => (
              <article className="storeEvent" key={h.id}>
                <strong>{actions[h.action] ?? kinds[h.action.toUpperCase()] ?? h.action}</strong>
                <div>{info(h)}</div>
                <small suppressHydrationWarning>
                  {h.time.toLocaleString()} · {h.actor}
                </small>
              </article>
            ))}
        </Modal>
      )}
    </div>
  );
}

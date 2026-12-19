"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";

import { healthLabels, provider } from "@/lib/mailbox-service";
import type { MailData } from "@/lib/mailboxes";
import { Details } from "./details";
import { IpLink, MailboxRegistration, RegistrationField } from "@/components/admin/Registration";
export const path = "/admin/mailboxes";
export type Box = NonNullable<MailData["box"]>;
type Row = MailData["all"][number];
export const health = healthLabels as Record<string, string>;
export const fmt = (date: Date | null) =>
  date ? date.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "—";
export const localTime = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export const btn = "btn btn-secondary",
  primary = "btn btn-primary";
export function stage(r: Row) {
  return r.archived
    ? "已归档"
    : r.deliveredAt
      ? "已模拟交付"
      : r.owner
        ? "待交付"
        : r.accounts.length
          ? "已使用"
          : r.registering
            ? "注册中"
            : "未使用";
}
export async function request(data: object) {
  const res = await fetch("/api/admin/mailboxes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error || "操作失败");
  return json;
}
export type Run = (task: () => Promise<string | void>) => void;
export function MailboxPanel({ data: initial, auth }: { data: MailData; auth?: string }) {
  const [data, update] = useState(initial);
  const [pending, busy] = useState(false);
  const [message, setMessage] = useState(
    auth === "failed" ? "授权失败，请核对登录邮箱和微软应用配置" : auth === "ok" ? "授权成功" : "",
  );
  const run: Run = async (task) => {
    busy(true);
    setMessage("");
    try {
      const msg = await task();
      if (msg) setMessage(msg);
      if (msg || data.box) {
        const res = await fetch("/api/admin/mailboxes?item=" + (data.box?.id || ""), { cache: "no-store" });
        if (!res.ok) throw Error("操作已完成，刷新失败，请重新加载页面");
        update(
          JSON.parse(await res.text(), (key, value) =>
            value &&
            ["createdAt", "registeredAt", "updatedAt", "expires", "deliveredAt", "paidAt"].includes(key)
              ? new Date(value)
              : value,
          ),
        );
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "请求失败");
    } finally {
      busy(false);
    }
  };
  return (
    <div className="mbx stack">
      <div className="mb-head">
        <h1 className="page-title">{data.box ? <Link href={path}>‹ 邮箱管理</Link> : "邮箱管理"}</h1>
        <span className="muted">测试环境 · 仅模拟交付</span>
      </div>
      {(message || pending) && (
        <div role="status" className="mb-notice">
          {pending ? "正在处理…" : message}
        </div>
      )}
      <fieldset disabled={pending}>
        {data.box ? (
          <Details data={data} box={data.box} run={run} auth={auth} />
        ) : (
          <List rows={data.all} run={run} />
        )}
      </fieldset>
    </div>
  );
}
function List({ rows, run }: { rows: Row[]; run: Run }) {
  const [mode, setMode] = useState("");
  const [q, search] = useState("");
  const [filter, set] = useState<Record<string, string>>({});
  const [selected, choose] = useState<string[]>([]);
  const [page, go] = useState(0);
  const [bulk, action] = useState("");
  const [sort, order] = useState("最新入库");
  const live = rows.filter((r) => !r.archived);
  const unusable = (r: Row) => !["ACTIVE", "PENDING"].includes(r.health);
  const statuses = ["未使用", "注册中", "已使用", "待交付", "已模拟交付", "已归档"];
  const has = (r: Row, k: string) => r.accounts.some((a) => a.mailboxService === k);
  function apply(k: string, v: string) {
    set({ ...filter, [k]: v });
    go(0);
    choose([]);
  }
  const list = rows.filter(
    (r) =>
      [r.email, r.owner?.email, r.batch, r.registrationIp?.address]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()) &&
      (filter.使用状态 === "异常"
        ? unusable(r) && !r.archived
        : filter.使用状态
          ? stage(r) === filter.使用状态
          : !r.archived) &&
      (!filter.邮箱类型 || provider(r.email) === filter.邮箱类型) &&
      (!filter.邮箱状态 || health[r.health] === filter.邮箱状态) &&
      (!filter.入库批次 || r.batch === filter.入库批次) &&
      ["CLAUDE", "GPT"].every((k) => !filter[k] || has(r, k) === (filter[k] === "已关联")),
  );
  if (sort === "最早入库") list.reverse();
  if (sort === "邮箱名称") list.sort((a, b) => a.email.localeCompare(b.email));
  const current = Math.min(page, Math.max(0, Math.ceil(list.length / 20) - 1)),
    shown = list.slice(current * 20, current * 20 + 20);
  const reset = () => {
    set({});
    search("");
    go(0);
    choose([]);
  };
  return (
    <div className="stack">
      <div className="mb-counts">
        {["全部邮箱", ...statuses.slice(0, -1), "异常"].map((v, i) => (
          <button
            key={v}
            className="card"
            aria-pressed={(filter.使用状态 || "全部邮箱") === v}
            onClick={() => {
              reset();
              set({ 使用状态: i ? v : "" });
            }}
          >
            {v}
            <b>
              {!i ? live.length : live.filter((r) => (v === "异常" ? unusable(r) : stage(r) === v)).length}
            </b>
          </button>
        ))}
      </div>
      <div className="mb-head">
        <input
          className="input"
          aria-label="搜索邮箱、IP、客户或批次"
          placeholder="搜索邮箱、IP、客户或批次"
          type="search"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            go(0);
            choose([]);
          }}
        />
        <div className="row">
          <button className={btn} onClick={() => setMode("批量导入")}>
            批量导入
          </button>
          <button className={primary} onClick={() => setMode("新增邮箱")}>
            ＋ 新增邮箱
          </button>
        </div>
      </div>
      {mode && (
        <Editor
          key={mode}
          mode={mode}
          close={() => {
            setMode("");
            reset();
          }}
          run={run}
        />
      )}
      <div className="mb-filters">
        {Object.entries({
          邮箱类型: [...new Set(rows.map((r) => provider(r.email)))],
          邮箱状态: Object.values(health),
          使用状态: [...statuses, "异常"],
          CLAUDE: ["已关联", "未关联"],
          GPT: ["已关联", "未关联"],
          入库批次: [...new Set(rows.map((r) => r.batch))],
        }).map(([k, options]) => (
          <select
            className="input"
            key={k}
            aria-label={k}
            value={filter[k] || ""}
            onChange={(e) => apply(k, e.target.value)}
          >
            <option value="">{k}</option>
            {options.map((v) => (
              <option value={v} key={v}>
                {["CLAUDE", "GPT"].includes(k) ? k + " · " : ""}
                {v}
              </option>
            ))}
          </select>
        ))}
        <button className={btn} onClick={reset}>
          重置
        </button>
      </div>
      <div className="card mb-card">
        <div className="mb-head">
          <label>
            <input
              type="checkbox"
              checked={!!shown.length && shown.every((r) => selected.includes(r.id))}
              onChange={(e) => choose(e.target.checked ? shown.map((r) => r.id) : [])}
            />{" "}
            本页全选 · 共 {list.length} 个
          </label>
          <select
            className="input"
            aria-label="排序"
            value={sort}
            onChange={(e) => {
              order(e.target.value);
              choose([]);
            }}
          >
            {["最新入库", "最早入库", "邮箱名称"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
        {!!selected.length && (
          <div className="row">
            <select className="input" value={bulk} onChange={(e) => action(e.target.value)}>
              <option value="">批量操作</option>
              {Object.entries(health).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
              <option value="archive">归档</option>
              <option value="restore">恢复</option>
            </select>
            <button
              className={btn}
              disabled={!bulk}
              onClick={() =>
                run(async () => {
                  if (!confirm("确认修改所选 " + selected.length + " 个邮箱？")) return;
                  await request({ op: "bulk", value: bulk, ids: selected });
                  reset();
                  return "已更新所选邮箱";
                })
              }
            >
              应用到 {selected.length} 项
            </button>
          </div>
        )}
        {!shown.length && (
          <div className="mb-empty">
            <h2>{rows.length ? "没有符合条件的邮箱" : "还没有邮箱"}</h2>
            <p>
              {rows.length
                ? "请调整筛选条件或查看已归档记录。"
                : "新增单个邮箱，或批量导入地址。导入前可检查重复项和已有 AI 账号。"}
            </p>
          </div>
        )}
        {shown.map((r) => (
          <div key={r.id} className="mb-line">
            <div>
              <input
                type="checkbox"
                aria-label={r.email}
                checked={selected.includes(r.id)}
                onChange={(e) =>
                  choose(e.target.checked ? [...selected, r.id] : selected.filter((id) => id !== r.id))
                }
              />{" "}
              <Link className="text-link" href={path + "?item=" + r.id}>
                {r.email}
              </Link>{" "}
              <button
                className="text-link"
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(r.email);
                    return "已复制地址";
                  })
                }
              >
                复制
              </button>
              <small>
                {provider(r.email)} · {r.batch} · {fmt(r.createdAt)}
              </small>
              <small>
                <IpLink value={r.registrationIp} />
                {r.recoveryInbox && r.recoveryInbox.status !== "ACTIVE" && (
                  <>
                    {" "}
                    ·{" "}
                    <Link
                      href={"/admin/resources?kind=recovery&item=" + r.recoveryInbox.id}
                      className="text-link ops-risk"
                    >
                      辅助邮箱待查
                    </Link>
                  </>
                )}
              </small>
            </div>
            <div>
              <span
                className={
                  "badge " +
                  (r.health === "ACTIVE" ? "badge-paid" : unusable(r) ? "badge-failed" : "badge-example")
                }
              >
                {health[r.health]}
              </span>{" "}
              {stage(r)}
              <small>{r.owner?.email || "未分配客户"}</small>
            </div>
            <div>
              Claude {has(r, "CLAUDE") ? "✓" : "—"}　GPT {has(r, "GPT") ? "✓" : "—"}
            </div>
            <Link className="text-link" href={path + "?item=" + r.id}>
              详情 ›
            </Link>
          </div>
        ))}
      </div>
      <div className="row">
        <button
          className={btn}
          disabled={!current}
          onClick={() => {
            go(current - 1);
            choose([]);
          }}
        >
          上一页
        </button>
        {current + 1} / {Math.max(1, Math.ceil(list.length / 20))}
        <button
          className={btn}
          disabled={(current + 1) * 20 >= list.length}
          onClick={() => {
            go(current + 1);
            choose([]);
          }}
        >
          下一页
        </button>
      </div>
    </div>
  );
}
type Preview = {
  count: number;
  skipped: string[];
  matches: { id: string; email: string; service: string }[];
};
export function Editor({ mode, box, run, close }: { mode: string; box?: Box; run: Run; close: () => void }) {
  const [preview, show] = useState<Preview>();
  const [raw, setRaw] = useState("");
  const [now] = useState(() => localTime(new Date()));
  const many = mode === "批量导入";
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const val = (k: string) => String(fields.get(k) || "").trim();
    run(async () => {
      const batch = val("batch");
      const row = {
        registrationIpId: val("registrationIpId") || null,
        email: val("email"),
        recovery: val("recovery") || null,
        note: val("note"),
        registeredAt: val("registeredAt") ? new Date(val("registeredAt")).toISOString() : null,
        password: fields.get("password") || undefined,
        backup: fields.get("backup") || undefined,
        health: val("health"),
      };
      if (box) {
        await request({
          ...row,
          op: "edit",
          id: box.id,
          version: box.updatedAt,
          registering: fields.has("registering"),
        });
        close();
        return "已更新";
      }
      if (!many) {
        const saved: Preview = await request({ op: "create", rows: [row], batch });
        close();
        return saved.matches.length
          ? "邮箱已保存，已关联 " + saved.matches.length + " 个 AI 账号"
          : "邮箱已保存";
      }
      const lines = raw
        .trim()
        .split(/\r?\n/)
        .filter((l) => l.trim() && !/^email(,|$)/i.test(l));
      const rows = lines.map((l, i) => {
        const [email, recovery, date, ...note] = l.split(",").map((s) => s.trim());
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || (date && isNaN(Date.parse(date))))
          throw Error("请检查第 " + (i + 1) + " 行邮箱或日期");
        return {
          email,
          recovery: recovery || null,
          registrationIpId: row.registrationIpId,
          registeredAt: date ? new Date(date).toISOString() : null,
          note: note.join(","),
          health: row.health,
        };
      });
      if (!rows.length || rows.length > 500) throw Error("每次可导入 1–500 行");
      const result: Preview = await request({
        op: preview ? "import" : "preview",
        rows,
        batch,
        matches: preview?.matches.map((m) => m.id),
      });
      if (!preview) {
        show(result);
        return;
      }
      close();
      return "成功添加 " + result.count + " 个邮箱，跳过 " + result.skipped.length + " 个";
    });
  }
  return (
    <form
      className="card mb-card stack"
      method="post"
      onSubmit={submit}
      onChange={() => show(undefined)}
      autoComplete="off"
    >
      <h2>{mode}</h2>
      {!many && !box && <p className="muted">保存时会自动关联使用此邮箱且未被订单占用的在库 AI 账号。</p>}
      {many ? (
        <>
          <a
            className="text-link"
            download="mailboxes.csv"
            href="data:text/csv;charset=utf-8,email,recovery,registeredAt,note%0A"
          >
            下载 CSV 模板
          </a>
          <p className="muted">
            每行一个邮箱，或依次填写邮箱、辅助邮箱、注册日期、备注，用英文逗号分隔。请勿上传密码。
          </p>
          <input
            type="file"
            accept=".csv,.txt"
            onChange={async (e) => setRaw((await e.target.files?.[0]?.text()) || "")}
          />
          <textarea
            className="input"
            rows={6}
            value={raw}
            required
            placeholder="name@outlook.com"
            onChange={(e) => setRaw(e.target.value)}
          />
        </>
      ) : null}
      <div className="mb-grid">
        {!many && (
          <>
            <label>
              邮箱地址
              <input
                className="input"
                name="email"
                defaultValue={box?.email}
                readOnly={!!box}
                required
                type="email"
              />
            </label>
            <label>
              邮箱密码
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                name="password"
                placeholder={box ? "留空不修改" : "选填"}
              />
            </label>
            <MailboxRegistration current={box?.registrationIp} recovery={box?.recovery} editing={!!box} />
            <label>
              辅助邮箱密码
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                name="backup"
                placeholder="更换辅助邮箱后请重新填写"
              />
            </label>
            <label>
              注册时间
              <input
                className="input"
                type="datetime-local"
                name="registeredAt"
                defaultValue={box ? (box.registeredAt ? localTime(box.registeredAt) : "") : now}
              />
            </label>
          </>
        )}
        {many && (
          <div>
            <RegistrationField />
            <small>仅当整批使用同一个 IP 时选择。</small>
          </div>
        )}
        {!box && (
          <label>
            入库批次
            <input className="input" name="batch" defaultValue={now.slice(0, 10)} required />
          </label>
        )}
        <label>
          邮箱状态
          <select name="health" className="input" defaultValue={box?.health || "PENDING"}>
            {Object.entries(health).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {!many && (
          <label>
            备注
            <input className="input" name="note" defaultValue={box?.note} />
          </label>
        )}
        {box && !box.accounts.length && (
          <label>
            <input name="registering" type="checkbox" defaultChecked={box.registering} /> 正在注册 AI 账号
          </label>
        )}
      </div>
      {preview && (
        <div className="mb-notice">
          可添加 {preview.count} 个 · 跳过 {preview.skipped.length} 个 · 将关联 {preview.matches.length}{" "}
          个已有账号
          {preview.matches.map((m) => (
            <p key={m.id}>
              {m.email} · {m.service}
            </p>
          ))}
          {preview.skipped.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </div>
      )}
      <div className="row">
        <button className={primary} disabled={preview?.count === 0}>
          {box ? "保存修改" : !many ? "保存" : preview ? "确认添加并关联" : "预览"}
        </button>
        <button type="button" className={btn} onClick={close}>
          取消
        </button>
      </div>
    </form>
  );
}

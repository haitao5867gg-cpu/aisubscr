"use client";
import Link from "next/link";
import { useEffect, useState, useId, type FormEvent } from "react";
import {
  effectiveStatus,
  inboxKey,
  phoneLabel,
  resourceUrl,
  resourceStates,
  type IpRef,
  type Choices,
  type PhoneRef,
} from "@/lib/operations/shared";
import { sendResource } from "./Controls";

type Group = "ip" | "phone" | "recovery";
function useChoices(group: Group) {
  const [data, setData] = useState<Choices>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let controller: AbortController | undefined;
    async function refresh() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      try {
        const response = await fetch("/api/admin/resources?choices=" + group, {
          cache: "no-store",
          signal: request.signal,
        });
        if (!response.ok) throw Error();
        const next = await response.json();
        if (!request.signal.aborted) {
          setData(next);
          setError(false);
        }
      } catch {
        if (!request.signal.aborted) setError(true);
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [group]);
  return { data, error };
}

export function IpLink({ value }: { value?: IpRef | null }) {
  if (!value) return <span className="muted">IP 待补</span>;
  const status = effectiveStatus(value);
  return (
    <Link
      href={resourceUrl("ip", value.id)}
      className={"text-link ops-ip" + (status !== "ACTIVE" ? " ops-risk" : "")}
    >
      {value.address}
      {status !== "ACTIVE" ? " · " + resourceStates[status] : ""}
    </Link>
  );
}

function IpSelect({
  ips,
  current,
  historical = false,
  error = false,
  name = "registrationIpId",
}: {
  ips?: IpRef[];
  current?: IpRef | null;
  historical?: boolean;
  error?: boolean;
  name?: string;
}) {
  const fieldId = useId();
  const options = ips ?? (current ? [current] : []);
  const available = options.filter((r) => effectiveStatus(r) === "ACTIVE");
  const retired = options.filter(
    (r) => effectiveStatus(r) !== "ACTIVE" && (historical || current?.id === r.id),
  );
  return (
    <div className="label">
      <div className="ops-spread">
        <label htmlFor={fieldId}>注册 IP</label>
        <a className="text-link" href={resourceUrl("ip")} target="_blank" rel="noopener">
          管理 IP ↗
        </a>
      </div>
      <select id={fieldId} name={name} className="input" defaultValue={current?.id ?? ""}>
        <option value="">{!ips && !error ? "正在读取…" : "暂未记录"}</option>
        {available.map((r) => (
          <option key={r.id} value={r.id}>
            {r.address}
          </option>
        ))}
        {!!retired.length && (
          <optgroup label="仅限补录真实注册记录">
            {retired.map((r) => (
              <option key={r.id} value={r.id}>
                {r.address} · {resourceStates[effectiveStatus(r)]}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {error ? (
        <span className="ops-field-hint ops-risk">读取失败，请重新打开页面</span>
      ) : ips && !available.length && !retired.length ? (
        <span className="ops-field-hint">暂无可用 IP，可在新标签页录入后返回。</span>
      ) : null}
    </div>
  );
}

export function RegistrationField({
  current,
  historical,
  name,
}: {
  current?: IpRef | null;
  historical?: boolean;
  name?: string;
}) {
  const { data, error } = useChoices("ip");
  return <IpSelect ips={data?.ips} current={current} historical={historical} name={name} error={error} />;
}

export function IpCorrection({
  record,
  target,
  onSaved,
}: {
  record: { id: string; updatedAt: Date | string; registrationIp: IpRef | null };
  target: "ai_account" | "mailbox" | "payment_account";
  onSaved: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = String(new FormData(event.currentTarget).get("registrationIpId") || "") || null;
    if (next === record.registrationIp?.id || (!next && !record.registrationIp)) return;
    if (record.registrationIp && !confirm("确认更正原注册 IP？此操作将记入审计日志。")) return;
    setBusy(true);
    setError("");
    setDone(false);
    try {
      await sendResource({
        op: "ip.correct",
        target,
        id: record.id,
        registrationIpId: next,
        updatedAt: new Date(record.updatedAt).toISOString(),
      });
      await onSaved();
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} method="post" className="stack" onChange={() => setDone(false)}>
      <RegistrationField current={record.registrationIp} historical />
      <div className="ops-spread">
        <span className="ops-copy">仅记录注册时实际使用的出口。</span>
        <button className="btn btn-secondary" disabled={busy}>
          保存注册 IP
        </button>
      </div>
      {error && (
        <p className="ops-error" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="ops-ok" role="status">
          已保存注册 IP
        </p>
      )}
    </form>
  );
}

export function MailboxRegistration({
  current,
  recovery,
  editing,
}: {
  current?: IpRef | null;
  recovery?: string | null;
  editing: boolean;
}) {
  const { data, error } = useChoices("recovery");
  const [value, setValue] = useState(recovery || "");
  const pool = data?.recoveries ?? [],
    match = pool.find((r) => inboxKey(r.email) === inboxKey(value));
  const available = pool.filter((r) => r.status === "ACTIVE" && r._count.mailboxes < r.capacity);
  const chosen = available[0];
  const id = useId();
  return (
    <>
      <IpSelect ips={data?.ips} error={error} current={current} historical={editing} />
      <div className="label">
        <div className="ops-spread">
          <label htmlFor={id}>辅助邮箱</label>
          <a className="text-link" target="_blank" rel="noopener" href={resourceUrl("recovery")}>
            管理辅助邮箱 ↗
          </a>
        </div>
        <input
          className="input"
          id={id}
          name="recovery"
          value={value}
          type="email"
          autoComplete="off"
          placeholder="选择或填写实际绑定的邮箱"
          list={id + "-choices"}
          onChange={(e) => setValue(e.target.value)}
        />
        <datalist id={id + "-choices"}>
          {available.map((r) => (
            <option key={r.id} value={r.email}>
              已关联 {r._count.mailboxes} / {r.capacity}
            </option>
          ))}
        </datalist>
        {match && (
          <span
            className={
              "ops-field-hint" +
              (match.status !== "ACTIVE" || match._count.mailboxes >= match.capacity ? " ops-risk" : "")
            }
          >
            {resourceStates[match.status]} · 已关联 {match._count.mailboxes} / {match.capacity}
          </span>
        )}
        {chosen && chosen.id !== match?.id && (
          <button type="button" className="text-link ops-field-hint" onClick={() => setValue(chosen.email)}>
            使用推荐邮箱 · {chosen.email}（{chosen._count.mailboxes}/{chosen.capacity}）
          </button>
        )}
        {data && !chosen && <span className="ops-field-hint">暂时没有已核验且有余量的辅助邮箱。</span>}
        {editing && value !== (recovery || "") && (
          <span className="ops-field-hint ops-risk">
            请先在邮箱服务商处确认变更。保存会清除旧辅助邮箱密码。
          </span>
        )}
      </div>
    </>
  );
}

export function StoreRegistration({
  current,
  line,
  editing,
  phone,
}: {
  current?: IpRef | null;
  line?: PhoneRef | null;
  editing: boolean;
  phone?: string | null;
}) {
  const { data, error } = useChoices("phone");
  const [choice, choose] = useState(line?.id ?? (editing && phone === undefined ? "keep" : "manual"));
  const phones = data?.phones ?? (line ? [line] : []);
  const id = useId();
  return (
    <>
      <IpSelect ips={data?.ips} error={error} current={current} historical={editing} />
      <div className="label">
        <div className="ops-spread">
          <label htmlFor={id}>关联手机号</label>
          <a className="text-link" href={resourceUrl("phone")} target="_blank" rel="noopener">
            管理号码 ↗
          </a>
        </div>
        <select
          className="input"
          id={id}
          name="phoneChoice"
          value={choice}
          onChange={(e) => choose(e.target.value)}
        >
          {editing && <option value="keep">保留已存号码</option>}
          <option value="manual">手动填写</option>
          {phones
            .filter((p) => effectiveStatus(p) === "ACTIVE" || p.id === line?.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {phoneLabel(p)} · {resourceStates[effectiveStatus(p)]}
              </option>
            ))}
          {editing && <option value="clear">清除号码</option>}
        </select>
        {line && (
          <a
            className="text-link ops-field-hint"
            href={resourceUrl("phone", line.id)}
            target="_blank"
            rel="noopener"
          >
            查看关联账号 ↗
          </a>
        )}
      </div>
      {choice === "manual" && (
        <label className="label">
          绑定手机号
          <input
            className="input"
            name="phone"
            type="tel"
            placeholder="+1 202 555 0100"
            defaultValue={phone ?? ""}
            autoComplete="off"
            maxLength={32}
            required={editing}
          />
          <span className="ops-field-hint">带国际区号的号码会同步到手机号管理。</span>
        </label>
      )}
      {phone !== undefined && choice !== "manual" && (
        <div className="label">
          已存手机号<div className="ops-secret">{phone || "暂无"}</div>
          {choice === "keep" && phone && (
            <button className="text-link" type="button" onClick={() => choose("manual")}>
              编辑并关联号码
            </button>
          )}
        </div>
      )}
    </>
  );
}

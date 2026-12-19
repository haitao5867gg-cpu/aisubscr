"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import type { MailData } from "@/lib/mailboxes";
import { type Run, type Box, btn, primary, fmt, health, stage, Editor, request } from "./panel";
import { IpCorrection, IpLink, RegistrationField } from "@/components/admin/Registration";
import { resourceUrl, resourceStates } from "@/lib/operations/shared";

const actions: Record<string, string> = {
  create: "录入邮箱",
  link: "关联 AI 账号",
  disconnect: "解除本地授权",
  authorize: "微软授权",
  inbox: "查看收件箱",
  simulate: "模拟交付",
  edit: "编辑资料",
  registration: "修改注册资料",
  bulk: "批量更新",
  view: "查看",
  copy: "复制",
  reserve: "订单锁定",
  release: "释放锁定",
};
export function Details({ box: b, data, run, auth }: { box: Box; data: MailData; run: Run; auth?: string }) {
  const [tab, set] = useState(auth ? 1 : 0);
  const [editing, edit] = useState(false);
  const active = !b.deliveredAt && !b.archived;
  const normal = active && b.health === "ACTIVE";
  return (
    <div className="stack">
      <div className="mb-head">
        <div>
          <h2>{b.email}</h2>
          <p className="muted">
            {health[b.health]} · {stage(b)} · {b.owner?.email || "未分配客户"}
          </p>
        </div>
        <button
          className={btn}
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(b.email);
              return "已复制邮箱";
            })
          }
        >
          复制地址
        </button>
      </div>
      <div className="row">
        {["基础资料", "收件箱", "AI 账号", "关联订单", "操作记录"].map((v, i) => (
          <button
            key={v}
            className={tab === i ? primary : btn}
            onClick={() => {
              set(i);
              edit(false);
            }}
          >
            {v}
          </button>
        ))}
      </div>
      {tab === 0 &&
        (editing ? (
          <Editor mode="修改邮箱资料" box={b} run={run} close={() => edit(false)} />
        ) : (
          <section className="card mb-card stack">
            <div className="mb-grid">
              <div>
                注册时间<small>{fmt(b.registeredAt)}</small>
              </div>
              <div>
                入库时间<small>{fmt(b.createdAt)}</small>
              </div>
              <div>
                批次<small>{b.batch}</small>
              </div>
              <div>
                辅助邮箱
                <small>
                  {b.recoveryInbox ? (
                    <Link className="text-link" href={resourceUrl("recovery", b.recoveryInbox.id)}>
                      {b.recovery} · {resourceStates[b.recoveryInbox.status]} ·{" "}
                      {b.recoveryInbox._count.mailboxes}/{b.recoveryInbox.capacity}
                    </Link>
                  ) : (
                    b.recovery || "—"
                  )}
                </small>
              </div>
              <div>
                注册 IP
                <small>
                  <IpLink value={b.registrationIp} />
                </small>
              </div>
              <div>
                备注<small>{b.note || "—"}</small>
              </div>
            </div>
            {active && (
              <>
                <Secret box={b} field="secret" run={run} />
                <Secret box={b} field="recoverySecret" run={run} />
                <div className="row">
                  <button className={primary} onClick={() => edit(true)}>
                    编辑资料
                  </button>
                  {!b.accounts.length && (
                    <button
                      className={btn}
                      onClick={() =>
                        run(async () => {
                          if (!confirm("归档后将停止后台收信，确认归档？")) return;
                          await request({ op: "bulk", ids: [b.id], value: "archive" });
                          return "已归档";
                        })
                      }
                    >
                      归档
                    </button>
                  )}
                </div>
              </>
            )}
            {b.archived && (
              <button
                className={btn}
                onClick={() =>
                  run(async () => {
                    await request({ op: "bulk", ids: [b.id], value: "restore" });
                    return "已恢复";
                  })
                }
              >
                恢复邮箱
              </button>
            )}
            {b.deliveredAt && <p>已模拟交付，密码和邮件访问已关闭。</p>}
            {!active && (
              <details>
                <summary>补录历史注册 IP</summary>
                <IpCorrection
                  record={b}
                  target="mailbox"
                  onSaved={async () => {
                    run(async () => "已更新注册 IP");
                  }}
                />
              </details>
            )}
          </section>
        ))}
      {tab === 1 &&
        (active ? <Inbox box={b} configured={data.configured} run={run} /> : <p>已停止收件箱访问。</p>)}
      {tab === 2 &&
        ["CLAUDE", "GPT"].map((service) => {
          const a = b.accounts.find((a) => a.mailboxService === service);
          const pay = a?.paymentBinding?.paymentAccount;
          return (
            <section className="card mb-card stack" key={service}>
              <h2>{service === "CLAUDE" ? "Claude" : "GPT"}</h2>
              {a ? (
                <>
                  <div className="mb-grid">
                    <div>
                      关联产品<small>{a.product?.name || "未关联商品"}</small>
                    </div>
                    <div>
                      检测 / 库存
                      <small>
                        {a.checkStatus} ·{" "}
                        {a.stockStatus === "SOLD" ? "已售" : a.orderItem ? "已锁定" : "在库"}
                      </small>
                    </div>
                    <div>
                      账号录入时间<small>{fmt(a.createdAt)}</small>
                    </div>
                    <div>
                      注册 IP
                      <small>
                        <IpLink value={a.registrationIp} />
                      </small>
                    </div>
                  </div>
                  {pay && (
                    <Link className="text-link" href={"/admin/payment-accounts?item=" + pay.id}>
                      支付账号 · {pay.email}
                    </Link>
                  )}
                  <Link className="text-link" href={"/admin/ai-accounts?q=" + encodeURIComponent(b.email)}>
                    查看 AI 账号 ›
                  </Link>
                </>
              ) : (
                <>
                  <p>尚未关联</p>
                  {normal && !b.owner && (
                    <form
                      className="stack"
                      method="post"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const registrationIpId =
                          new FormData(event.currentTarget).get("registrationIpId") || null;
                        run(async () => {
                          if (!confirm("确认已在 " + service + " 注册？这里只创建后台记录。")) return;
                          const res = await fetch("/api/admin/ai-accounts", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              platform: service === "CLAUDE" ? "Claude" : "GPT",
                              accountRef: b.email,
                              registrationIpId,
                            }),
                          });
                          if (!res.ok) throw Error((await res.json()).error);
                          return "已创建并关联账号";
                        });
                      }}
                    >
                      <RegistrationField />
                      <button className={btn}>新增 {service} 账号记录</button>
                    </form>
                  )}
                  {!normal && <p className="muted">邮箱状态正常后可新增记录。</p>}
                </>
              )}
            </section>
          );
        })}
      {tab === 3 && (
        <section className="card mb-card stack">
          {!b.owner && <p>暂无关联订单</p>}
          {b.accounts.map((a) => {
            const o = a.orderItem?.order;
            return o ? (
              <div key={a.id}>
                <Link href={"/admin/orders/" + o.id} className="text-link">
                  {o.orderNo} · {a.platform} · {o.status}
                </Link>
                <small>
                  下单 {fmt(o.createdAt)} · 支付 {fmt(o.paidAt)}
                </small>
              </div>
            ) : (
              <p key={a.id}>{a.platform} 尚未分配订单</p>
            );
          })}
          <p>模拟交付时间　{fmt(b.deliveredAt)}</p>
          {b.owner && active && (
            <>
              <p className="muted">
                所有关联账号均需由同一客户支付。仅标记邮箱模拟交付并停止本地授权，不发送密码、不修改订单履约状态。
              </p>
              <button
                className={primary}
                onClick={() =>
                  run(async () => {
                    if (!confirm("模拟交付后将关闭本邮箱的密码查看、编辑与收件功能，确认继续？")) return;
                    await request({ op: "deliver", id: b.id });
                    return "模拟交付完成";
                  })
                }
              >
                模拟交付
              </button>
            </>
          )}
        </section>
      )}
      {tab === 4 && (
        <div className="card mb-card stack">
          <h2>最近 100 条操作</h2>
          {data.history.map((h) => (
            <div key={h.id}>
              {actions[h.action.split(".")[1]] || h.action}　
              {h.note === "secret"
                ? "邮箱密码"
                : h.note === "recoverySecret"
                  ? "辅助密码"
                  : health[h.note || ""] || h.note}
              <small>
                {fmt(h.createdAt)} · {h.actorEmail}
              </small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function Secret({ box, field, run }: { box: Box; field: "secret" | "recoverySecret"; run: Run }) {
  const [value, show] = useState("");
  useEffect(() => {
    if (value) {
      const timer = setTimeout(() => show(""), 15000);
      return () => clearTimeout(timer);
    }
  }, [value]);
  const read = (purpose: string) =>
    run(async () => {
      const r = await request({ op: "reveal", id: box.id, field, purpose });
      if (purpose === "view") show(r.value);
      else {
        await navigator.clipboard.writeText(r.value);
        return "已复制密码";
      }
    });
  return (
    <div className="row">
      {field === "secret" ? "邮箱密码" : "辅助邮箱密码"}　
      {box[field] ? (
        <>
          <code>{value || "••••••••"}</code>
          <button className={btn} onClick={() => (value ? show("") : read("view"))}>
            {value ? "隐藏" : "查看"}
          </button>
          <button className={btn} onClick={() => read("copy")}>
            复制
          </button>
        </>
      ) : (
        "未保存"
      )}
    </div>
  );
}
type Message = { title: string; from: string; date: string; text: string };
function Inbox({ box: b, configured, run }: { box: Box; configured: boolean; run: Run }) {
  const [page, set] = useState<{ skip: number; more: boolean; messages: Message[] }>();
  const [q, search] = useState("");
  const load = (skip: number) =>
    run(async () => {
      set(undefined);
      set({ ...(await request({ op: "inbox", id: b.id, skip })), skip });
    });
  return (
    <section className="card mb-card stack">
      <h2>Microsoft Outlook · 只读</h2>
      <p>
        {!configured
          ? "测试站尚未配置微软应用，无法读取真实邮件。"
          : b.health !== "ACTIVE"
            ? "请先确认邮箱正常。"
            : b.grant
              ? "已授权至 " + fmt(b.expires)
              : b.expires
                ? "请重新授权"
                : "等待邮箱持有人授权"}
      </p>
      <div className="row">
        {configured && b.health === "ACTIVE" && (
          <button
            className={primary}
            onClick={() =>
              run(async () => {
                location.assign((await request({ op: "auth", id: b.id })).url);
              })
            }
          >
            {b.grant ? "重新授权" : "微软授权"}
          </button>
        )}
        {b.grant && (
          <button className={btn} onClick={() => load(0)}>
            刷新邮件
          </button>
        )}
        {b.expires && (
          <button
            className={btn}
            onClick={() =>
              run(async () => {
                await request({ op: "disconnect", id: b.id });
                set(undefined);
                return "已清除站内令牌。如需撤回微软同意，请在微软账户中管理应用权限。";
              })
            }
          >
            断开连接
          </button>
        )}
      </div>
      {!b.grant && <div className="mb-notice">模拟预览 · 以下为示例邮件，与当前邮箱无关</div>}
      <input
        className="input"
        placeholder="搜索本页主题或发件人"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {(b.grant
        ? page?.messages || []
        : [
            {
              title: "订阅确认示例",
              from: "demo@example.invalid",
              date: "",
              text: "这是一封示例邮件，授权后可在此查看纯文本正文。",
            },
          ]
      )
        .filter((m) => (m.title + m.from).toLowerCase().includes(q.toLowerCase()))
        .map((m, i) => (
          <details key={i}>
            <summary>
              {m.title || "无主题"}
              <small>
                {m.from}　{m.date && fmt(new Date(m.date))}
              </small>
            </summary>
            <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
          </details>
        ))}
      {page && b.grant && (
        <div className="row">
          <button className={btn} disabled={!page.skip} onClick={() => load(page.skip - 10)}>
            上一页
          </button>
          {page.messages.length} 封
          <button className={btn} disabled={!page.more} onClick={() => load(page.skip + 10)}>
            下一页
          </button>
        </div>
      )}
    </section>
  );
}

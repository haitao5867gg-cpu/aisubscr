import Link from "next/link";
import { prisma } from "@/lib/db";
import { reviewAccount, reviewSelect } from "@/lib/operations/worklist";
import { aiLink, appleLink, mailboxLink } from "@/lib/operations/impact";
import { businessDate } from "@/lib/operations/shared";
import { Status } from "./Controls";
import { IpLink } from "./Registration";

export async function OrderReview({
  orderId,
  ownerId,
  through,
}: {
  orderId: string;
  ownerId: string;
  through: Date | null;
}) {
  const lines = await prisma.orderItem.findMany({
    where: { orderId, OR: [{ usesAccountStock: true }, { aiAccounts: { some: {} } }] },
    select: {
      productName: true,
      id: true,
      quantity: true,
      accessDays: true,
      aiAccounts: { select: reviewSelect },
    },
  });
  if (!lines.length) return null;
  return (
    <section className="ops-box ops-padded stack">
      <div>
        <h2 className="ops-subtitle">交付核对</h2>
        <p className="ops-copy">仅管理员可见。逐项核对关联资料，交付说明中请勿填写密码、验证码或购卡信息。</p>
      </div>
      {lines.map((line) => {
        const until = through
          ? businessDate(through)
          : line.accessDays
            ? businessDate(new Date(Date.now() + line.accessDays * 86400000))
            : null;
        return (
          <div key={line.id} className="stack">
            <div className="ops-spread">
              <strong>{line.productName}</strong>
              <span className="muted">
                已关联 {line.aiAccounts.length} / {line.quantity} 个账号
              </span>
            </div>
            {line.quantity !== line.aiAccounts.length && (
              <p className="ops-warn">订单数量和关联账号数量不一致，请核实订单状态。</p>
            )}
            {line.aiAccounts.map((a) => {
              const { problems, missing } = reviewAccount(a, ownerId, until);
              const pay = a.paymentBinding?.paymentAccount,
                box = a.mailbox;
              return (
                <div key={a.id} className="stack ops-review">
                  <div className="ops-spread">
                    <Link className="ops-title-link" href={aiLink(a.id)}>
                      {a.platform} · {a.accountRef}
                    </Link>
                    <Status
                      value={problems.length ? "bad" : missing.length ? "warn" : "good"}
                      label={problems.length ? "需复核" : missing.length ? "资料待补" : "资料齐全"}
                    />
                  </div>
                  <dl className="ops-facts">
                    <div>
                      <dt>AI 注册 IP</dt>
                      <dd>
                        <IpLink value={a.registrationIp} />
                      </dd>
                    </div>
                    <div>
                      <dt>平台订阅到期日</dt>
                      <dd>{a.subscriptionEndsOn ?? "未记录"}</dd>
                    </div>
                    <div>
                      <dt>邮箱</dt>
                      <dd>
                        {box ? (
                          <Link className="text-link" href={mailboxLink(box.id)}>
                            {box.email} · {box.deliveredAt ? "已模拟交付" : "查看关联"}
                          </Link>
                        ) : (
                          "未关联"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>支付账号</dt>
                      <dd>
                        {pay ? (
                          <Link className="text-link" href={appleLink(pay.id)}>
                            {pay.email}
                          </Link>
                        ) : (
                          "未关联"
                        )}
                      </dd>
                    </div>
                  </dl>
                  {problems.length > 0 && <p className="ops-error">{problems.join("、")}</p>}
                  {missing.length > 0 && <p className="ops-warn">待补充　{missing.join("、")}</p>}
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}

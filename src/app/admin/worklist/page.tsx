import Link from "next/link";
import { notFound } from "next/navigation";
import { isStaging } from "@/lib/site";
import { requireAdminPage } from "@/lib/admin-page";
import { taskNames, taskTotals, workItems, type Category } from "@/lib/operations/worklist";
import { param, type InventoryParams } from "@/lib/operations/inventory";
import { parseListPage } from "@/lib/list-page";
import { Tasks } from "@/components/admin/Tasks";
import { Empty, Status } from "@/components/admin/Controls";
import { Icon } from "@/components/admin/Icon";

export const dynamic = "force-dynamic";
const hints: Record<Category, string> = {
  delivery: "已付款、待交付或待客户确认的订单。优先列出已超过预计时间的订单。",
  risk: "集中查看标记风险、受限或关联过于集中的资源。风险提示不会自动修改库存和订单。",
  check: "核验邮箱、支付账号和 AI 账号的可用状态。请在外部确认后更新记录。",
  missing: "同一条记录的缺失项合并显示。补齐资料后会自动移出列表。",
  expiry: "查看未来 7 天内到期的订阅与资源，以及已到期的平台订阅和在用资源。",
};
export default async function Worklist({ searchParams }: { searchParams: Promise<InventoryParams> }) {
  if (!isStaging()) notFound();
  await requireAdminPage();
  const params = await searchParams;
  const items = await workItems(),
    counts = taskTotals(items);
  const requested = param(params, "category");
  const category = Object.hasOwn(taskNames, requested)
    ? (requested as Category)
    : (items[0]?.category ?? "delivery");
  const query = param(params, "q"),
    type = param(params, "type");
  const list = items.filter((i) => i.category === category);
  const types = Array.from(new Set(list.map((i) => i.type)));
  const results = list.filter(
    (i) =>
      (!type || i.type === type) &&
      [i.name, i.reason, i.type].join(" ").toLowerCase().includes(query.toLowerCase()),
  );
  const limit = 20,
    pages = Math.max(1, Math.ceil(results.length / limit)),
    page = Math.min(parseListPage(params.page), pages);
  const href = (n: number) =>
    "/admin/worklist?" + new URLSearchParams({ category, q: query, type, page: String(n) });
  return (
    <div className="stack">
      <div className="ops-heading">
        <div>
          <h1 className="page-title">运营待办</h1>
          <p>按当前记录自动汇总，处理后返回这里核对进度。</p>
        </div>
        <Link className="btn btn-secondary" href="/admin/tickets?status=OPEN">
          <Icon name="tickets" />
          待处理工单
        </Link>
      </div>
      <Tasks counts={counts} current={category} />
      <section className="ops-box" aria-labelledby="worklist-heading">
        <div className="ops-padded">
          <h2 className="ops-subtitle" id="worklist-heading">
            {taskNames[category]}
          </h2>
          <p className="ops-copy">{hints[category]}</p>
        </div>
        <form method="get" className="ops-filter" key={category + type + query}>
          <input type="hidden" name="category" value={category} />
          <input
            type="search"
            name="q"
            className="input"
            aria-label="搜索待办"
            placeholder="搜索账号、资源、订单号或待办内容"
            defaultValue={query}
          />
          <select className="input" name="type" aria-label="待办类型" defaultValue={type}>
            <option value="">全部类型</option>
            {types.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <button type="submit" className="btn btn-primary">
            搜索
          </button>
          <Link className="text-link" href={"/admin/worklist?category=" + category}>
            重置
          </Link>
        </form>
        {results.length ? (
          <table className="ops-table ops-work">
            <thead>
              <tr>
                <th>账号或订单</th>
                <th>类型</th>
                <th>待办内容</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {results.slice((page - 1) * limit, page * limit).map((i) => (
                <tr key={i.href + i.type}>
                  <td>
                    <Link className="ops-title-link" href={i.href}>
                      {i.name}
                    </Link>
                  </td>
                  <td>
                    <Status
                      value={i.priority === 0 ? "bad" : i.priority === 1 ? "warn" : "blue"}
                      label={i.type}
                    />
                  </td>
                  <td>
                    {i.reason}
                    {i.date && <small>{i.date}</small>}
                  </td>
                  <td>
                    <Link className="text-link" href={i.href}>
                      {i.action} ›
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty
            icon="check"
            title={list.length ? "没有匹配的待办" : "暂无这类待办"}
            description={list.length ? "尝试重置筛选条件。" : "可以通过上方分类查看其他任务。"}
          />
        )}
        {results.length > 0 && (
          <div className="ops-pages">
            <span>共 {results.length} 条</span>
            {page > 1 && (
              <Link className="btn btn-secondary" href={href(page - 1)}>
                上一页
              </Link>
            )}
            {page} / {pages}
            {page < pages && (
              <Link className="btn btn-secondary" href={href(page + 1)}>
                下一页
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

import Link from "next/link";
import { Children, type ReactNode } from "react";
import { parseListPage } from "@/lib/list-page";
import type { InventoryParams } from "@/lib/operations/inventory";

export const listSize = 25;
export const listing = (path: string, params: InventoryParams, total: number) => {
  const pages = Math.max(1, Math.ceil(total / listSize));
  const page = Math.min(pages, parseListPage(params.page));
  function link(changes: Record<string, string>, base = path) {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, page: "", ...changes })) {
      if (typeof v === "string" && v) query.set(k, v);
    }
    return base + (query.size ? "?" + query : "");
  }
  return { total, pages, page, link, query: { take: listSize, skip: (page - 1) * listSize } };
};

export function ResultList({
  list,
  children,
  empty,
  locale = "zh",
}: {
  list: ReturnType<typeof listing> | null;
  children: ReactNode;
  empty: string;
  locale?: string;
}) {
  if (!list)
    return Children.count(children) ? (
      <div className="card">{children}</div>
    ) : (
      <p className="muted">{empty}</p>
    );
  const { page, total, pages, link } = list;
  const zh = locale === "zh";
  return (
    <div className="ops-box">
      {total > 0 ? children : <p className="ops-empty">{empty}</p>}
      <div className="ops-pages">
        <span>{zh ? "共 " + total + " 条" : total + " results"}</span>
        {pages > 1 && (
          <>
            {page > 1 && (
              <Link className="btn btn-secondary" href={link({ page: String(page - 1) })}>
                {zh ? "上一页" : "Previous"}
              </Link>
            )}
            {page} / {pages}
            {page < pages && (
              <Link className="btn btn-secondary" href={link({ page: String(page + 1) })}>
                {zh ? "下一页" : "Next"}
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function StatusFilters({
  entries,
  value,
  list,
  field = "status",
}: {
  entries: [string, string, number][];
  value?: string;
  list: ReturnType<typeof listing>;
  field?: string;
}) {
  return (
    <div className="ops-metrics">
      {entries.map(([k, label, count]) => (
        <Link
          key={k}
          aria-current={(value ?? "") === k ? "page" : undefined}
          href={list.link({ [field]: k })}
          scroll={false}
        >
          {label}
          <strong>{count}</strong>
        </Link>
      ))}
    </div>
  );
}

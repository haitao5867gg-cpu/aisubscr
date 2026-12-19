"use client";
import { useState, type ReactNode } from "react";
import { useDict, useLocale } from "../LocaleProvider";
import { Drawer, Empty, Status } from "./Controls";
import { Icon, type IconName } from "./Icon";

type Row = {
  id: string;
  title: string;
  meta: string;
  caption: string;
  active: boolean;
  warning?: string;
  editor: ReactNode;
};
type Props = {
  entries: Row[];
  add: (saved: () => void) => ReactNode;
  name: string;
  icon: IconName;
  states: [string, string];
  extra?: ReactNode;
  warning?: string;
};

export function Catalog({ entries, add, name, icon, states, extra, warning }: Props) {
  const t = useDict(),
    zh = useLocale() === "zh";
  const [query, search] = useState(""),
    [filter, choose] = useState("all"),
    [creating, open] = useState(false),
    [saved, done] = useState(false),
    [page, go] = useState(1);
  const status = [
    { key: "all", label: zh ? "全部" : "All", test: () => true },
    { key: "active", label: states[0], test: (r: Row) => r.active },
    { key: "off", label: states[1], test: (r: Row) => !r.active },
    ...(warning ? [{ key: "warn", label: warning, test: (r: Row) => !!r.warning }] : []),
  ];
  const show = status.find((s) => s.key === filter)!.test;
  const results = entries.filter(
    (r) =>
      show(r) && [r.title, r.caption, r.meta].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(results.length / 20)),
    current = Math.min(pages, page);
  const reset = () => {
    search("");
    choose("all");
    go(1);
  };
  return (
    <div className="stack">
      <div className="ops-metrics">
        {status.map((s) => (
          <button
            key={s.key}
            aria-pressed={filter === s.key}
            onClick={() => {
              choose(s.key);
              go(1);
            }}
          >
            {s.label}
            <strong>{entries.filter(s.test).length}</strong>
          </button>
        ))}
      </div>
      {saved && (
        <p className="ops-ok" role="status">
          {t.common.saved}
        </p>
      )}
      <div className="ops-box">
        <div className="ops-filter">
          <input
            type="search"
            className="input"
            aria-label={t.admin.searchAction}
            value={query}
            placeholder={zh ? "输入关键词筛选" : "Filter by keyword"}
            onChange={(e) => {
              search(e.target.value);
              go(1);
            }}
          />
          {(query || filter !== "all") && (
            <button className="text-link" onClick={reset}>
              {zh ? "重置" : "Reset"}
            </button>
          )}
          {extra}
          <button
            className="btn btn-primary"
            onClick={() => {
              done(false);
              open(true);
            }}
          >
            <Icon name="plus" />
            {name}
          </button>
        </div>
        {!results.length && (
          <Empty
            icon={icon}
            title={entries.length ? (zh ? "没有匹配的记录" : "No matches") : t.admin.empty}
          />
        )}
        {results.slice((current - 1) * 20, current * 20).map((r) => (
          <details key={r.id} className="ops-catalog">
            <summary>
              <div>
                <strong>{r.title}</strong>
                <small>{r.caption}</small>
              </div>
              <span>{r.meta}</span>
              <div className="ops-bar">
                <Status value={r.active ? "good" : "neutral"} label={r.active ? states[0] : states[1]} />
                {r.warning && <Status value="warn" label={r.warning} />}
              </div>
              <span className="ops-catalog-edit">
                {t.admin.edit}
                <Icon name="next" size={16} />
              </span>
            </summary>
            {r.editor}
          </details>
        ))}
        <div className="ops-pages">
          <span>{zh ? "共 " + results.length + " 条" : results.length + " results"}</span>
          {pages > 1 && (
            <>
              <button className="btn btn-secondary" onClick={() => go(current - 1)} disabled={current === 1}>
                {zh ? "上一页" : "Previous"}
              </button>
              {current} / {pages}
              <button
                className="btn btn-secondary"
                onClick={() => go(current + 1)}
                disabled={current === pages}
              >
                {zh ? "下一页" : "Next"}
              </button>
            </>
          )}
        </div>
      </div>
      {creating && (
        <Drawer title={name} close={() => open(false)}>
          {add(() => {
            reset();
            done(true);
            open(false);
          })}
        </Drawer>
      )}
    </div>
  );
}

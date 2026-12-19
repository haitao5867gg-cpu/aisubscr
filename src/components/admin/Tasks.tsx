import Link from "next/link";
import { taskNames, type TaskTotals, type Category } from "@/lib/operations/worklist";
import { Icon, type IconName } from "./Icon";

const glyph: Record<Category, IconName> = {
  delivery: "orders",
  risk: "warning",
  missing: "blog",
  check: "queue",
  expiry: "audit",
};
export function Tasks({ counts, current }: { counts: TaskTotals; current?: Category }) {
  return (
    <div className="ops-metrics ops-tasks">
      {(Object.keys(taskNames) as Category[]).map((key) => (
        <Link
          key={key}
          href={"/admin/worklist?category=" + key}
          className={key === "risk" && counts.risk ? "ops-impact" : ""}
          aria-current={key === current ? "page" : undefined}
        >
          <div className="ops-spread">
            <span>{taskNames[key]}</span>
            <Icon name={glyph[key]} size={17} />
          </div>
          <strong>{counts[key]}</strong>
        </Link>
      ))}
    </div>
  );
}

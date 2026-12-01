import type { Dict } from "@/i18n";

export function PaginationControls({
  label,
  page,
  previousHref,
  nextHref,
  labels,
}: {
  label: string;
  page: number;
  previousHref?: string;
  nextHref?: string;
  labels: Pick<Dict["storefront"], "previousPage" | "nextPage" | "pageNumber">;
}) {
  if (!previousHref && !nextHref) return null;
  return (
    <nav className="list-pages" aria-label={label}>
      {previousHref && <a className="btn btn-secondary" href={previousHref}>{labels.previousPage}</a>}
      <span className="muted" aria-current="page">{labels.pageNumber.replace("{n}", String(page))}</span>
      {nextHref && <a className="btn btn-secondary" href={nextHref}>{labels.nextPage}</a>}
    </nav>
  );
}

export function parseListPage(value: unknown) {
  return typeof value === "string" && /^[1-9]\d{0,4}$/.test(value) ? Number(value) : 1;
}

export type ListSearchParams = {
  q?: string | string[];
  status?: string | string[];
  page?: string | string[];
};

export function readListSearch<Status extends string>(
  params: ListSearchParams,
  statuses: readonly Status[],
): { query: string; status: Status | ""; page: number } {
  return {
    query: typeof params.q === "string" ? params.q.trim().slice(0, 80) : "",
    status: statuses.find((status) => status === params.status) ?? "",
    page: parseListPage(params.page),
  };
}

/** Adds only supported list fields to an existing internal list or record path. */
export function listHref(path: string, query: string, status: string, page = 1) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (status) params.set("status", status);
  if (page !== 1) params.set("page", String(page));
  const search = params.toString();
  return search ? path + "?" + search : path;
}

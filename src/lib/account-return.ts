export function accountReturnPath(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/account";

  const origin = "https://aisubscr.invalid";
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.pathname.startsWith("//")) return "/account";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/account";
  }
}

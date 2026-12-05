export const telegramSupportUrl = "https://t.me/+i1L8T93oLU44NWU1";

/** Public origin used for canonical URLs, Open Graph, and the sitemap. */
export function siteUrl() {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://aisubscr.com";
  return raw.replace(/\/$/, "");
}

export function isStaging() {
  return process.env.AISUBSCR_ENV === "staging";
}

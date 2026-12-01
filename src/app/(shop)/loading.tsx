import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";

export default async function ShopLoading() {
  const t = getDict(await getLocale());
  return (
    <div className="card store-loading" role="status">
      <span className="store-loading-indicator" aria-hidden="true" />
      <span>{t.common.loading}</span>
    </div>
  );
}

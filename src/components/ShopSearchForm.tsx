import { ShopIcon } from "./ShopIcon";

export function ShopSearchForm({
  action,
  label,
  placeholder,
  submitLabel,
  query,
  filters = {},
}: {
  action: string;
  label: string;
  placeholder: string;
  submitLabel: string;
  query: string;
  filters?: Record<string, string>;
}) {
  return (
    <form action={action} method="get" role="search" aria-label={label} className="catalog-search" key={query}>
      {Object.entries(filters).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <label className="catalog-search-field">
        <ShopIcon name="search" />
        <span className="sr-only">{label}</span>
        <input className="input" type="search" name="q" placeholder={placeholder} defaultValue={query} maxLength={80} />
      </label>
      <button type="submit" className="btn btn-primary">{submitLabel}</button>
    </form>
  );
}

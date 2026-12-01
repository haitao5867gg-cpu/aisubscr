export type ShopIconName = "bag" | "order" | "help" | "book" | "account" | "menu" | "close" | "search" | "shield" | "chat" | "monitor" | "sun" | "moon";

export function ShopIcon({ name }: { name: ShopIconName }) {
  return <span className="shop-icon" data-glyph={name} aria-hidden="true" />;
}

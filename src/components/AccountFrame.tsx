import Link from "next/link";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { ShopIcon, type ShopIconName } from "./ShopIcon";

export async function AccountFrame({
  current,
  children,
}: {
  current: "home" | "orders" | "tickets" | "security";
  children: React.ReactNode;
}) {
  const zh = getDict(await getLocale());
  const items: { id: typeof current; href: string; label: string; icon: ShopIconName }[] = [
    { id: "home", href: "/account", label: zh.nav.account, icon: "account" },
    { id: "orders", href: "/orders", label: zh.nav.orders, icon: "order" },
    { id: "tickets", href: "/tickets", label: zh.nav.tickets, icon: "chat" },
    { id: "security", href: "/account/security", label: zh.security.security, icon: "shield" },
  ];

  return (
    <div className="account-grid">
      <nav className="card side-nav" aria-label={zh.nav.account}>
        {items.map((item) => (
          <Link key={item.id} href={item.href} className={item.id === current ? "active" : ""} aria-current={item.id === current ? "page" : undefined}>
            <ShopIcon name={item.icon} />
            {item.label}
          </Link>
        ))}
        <Link href="/help"><ShopIcon name="help" /> {zh.help.title}</Link>
      </nav>
      <div className="stack">{children}</div>
    </div>
  );
}

"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDict, useLocale } from "../LocaleProvider";
import { LanguageSwitch } from "../LanguageSwitch";
import { ThemeToggle } from "../ThemeToggle";
import { LogoutButton } from "../LogoutButton";
import { Icon, type IconName } from "./Icon";
import { resourceNames, resourceUrl, type ResourceKind } from "@/lib/operations/shared";

type Entry = [string, string, IconName];
export function Workspace({
  children,
  totpEnabled,
  totpBlocked,
}: {
  children: ReactNode;
  totpEnabled: boolean;
  totpBlocked: boolean;
}) {
  const t = useDict(),
    m = t.admin,
    zh = useLocale() === "zh",
    path = usePathname(),
    router = useRouter();
  const rail = useRef<HTMLElement>(null),
    jump = useRef<HTMLDialogElement>(null);
  const [term, search] = useState("");
  const groups: { name: string; items: Entry[] }[] = [
    {
      name: zh ? "工作台" : "Workspace",
      items: [
        ["/admin", zh ? "运营概览" : m.overview, "home"],
        ["/admin/worklist", zh ? "运营待办" : "Worklist", "queue"],
        ["/admin/analytics", m.analytics, "chart"],
      ],
    },
    {
      name: zh ? "账号与资金" : "Inventory",
      items: [
        ["/admin/resources", zh ? "注册资源" : "Resources", "resources"],
        ["/admin/mailboxes", zh ? "邮箱管理" : "Mailboxes", "mailboxes"],
        ["/admin/payment-accounts", m.paymentAccounts.title, "store"],
        ["/admin/funding", zh ? "购卡与兑换" : "Cards & credit", "gift"],
        ["/admin/ai-accounts", m.aiAccounts.title, "ai"],
      ],
    },
    {
      name: zh ? "销售与服务" : "Sales & service",
      items: [
        ["/admin/orders", m.orders, "orders"],
        ["/admin/products", m.products, "products"],
        ["/admin/users", m.users, "users"],
        ["/admin/tickets", m.tickets, "tickets"],
        ["/admin/coupons", m.coupons, "coupons"],
      ],
    },
    {
      name: zh ? "内容与设置" : "Site & settings",
      items: [
        ["/admin/blog", m.blog, "blog"],
        ["/admin/faq", m.faq, "help"],
        ["/admin/settings", m.settings, "settings"],
        ["/admin/audit", m.audit, "audit"],
        ["/admin/security", m.security, "recovery"],
      ],
    },
  ];
  const entries = groups.flatMap((g) => g.items);
  const current = entries.find(
    ([href]) => href === path || (href !== "/admin" && path.startsWith(href + "/")),
  )?.[0];
  const shortcuts = Object.keys(resourceNames).map((key) => {
    const kind = key as ResourceKind;
    return [resourceUrl(kind), resourceNames[kind], kind] as Entry;
  });
  const results = [...entries, ...shortcuts].filter(([href, name]) =>
    (name + " " + href).toLowerCase().includes(term.trim().toLowerCase()),
  );
  const open = () => {
    search("");
    jump.current?.showModal();
  };
  useEffect(() => {
    const show = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", show);
    return () => window.removeEventListener("keydown", show);
  }, []);
  useEffect(() => {
    const nav = rail.current,
      link = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (!nav || !link) return;
    const a = nav.getBoundingClientRect(),
      b = link.getBoundingClientRect();
    if (b.left < a.left || b.right > a.right) nav.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
    if (b.top < a.top || b.bottom > a.bottom) nav.scrollTop += b.top - a.top - (a.height - b.height) / 2;
  }, [current]);
  const label = zh ? "快速导航" : "Quick navigation";
  return (
    <div className="ops-root">
      <header className="ops-top">
        <Link href="/admin" className="ops-brand">
          <span>A</span>AISubScr
        </Link>
        <span className="ops-environment">
          {zh ? "测试环境" : "Staging"}
          <span>{zh ? " · 模拟支付" : " · Mock"}</span>
        </span>
        <button
          type="button"
          className="ops-jump"
          aria-keyshortcuts="Meta+K Control+K"
          aria-label={label + " ⌘ K"}
          onClick={open}
        >
          <Icon name="search" />
          <span>{label}</span>
          <kbd>⌘ K</kbd>
        </button>
        <div className="ops-tools">
          <Link href="/" className="ops-site">
            {zh ? "查看商城" : "Store"} <Icon name="external" size={15} />
          </Link>
          <LanguageSwitch />
          <ThemeToggle />
          <LogoutButton compact />
        </div>
        <button type="button" aria-label={zh ? "全部菜单" : "All pages"} className="ops-menu" onClick={open}>
          <Icon name="menu" size={22} />
        </button>
      </header>
      <main id="main" className="admin-shell ops-layout">
        <nav ref={rail} className="side-nav ops-rail" aria-label={m.title}>
          {groups.map((g) => (
            <div key={g.name}>
              <p>{g.name}</p>
              {g.items.map(([href, name, icon]) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={false}
                  aria-current={href === current ? "page" : undefined}
                  className={href === current ? "active" : undefined}
                >
                  <Icon name={icon} />
                  {name}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="stack ops-main">
          {!totpEnabled && (
            <div className="alert alert-mock ops-notice" role="status">
              <Icon name="recovery" size={16} />
              <span>
                {totpBlocked ? m.totpMustEnroll : m.totpEncourage}{" "}
                {current !== "/admin/security" && (
                  <Link href="/admin/security" className="text-link">
                    {m.totpSetupLink}
                  </Link>
                )}
              </span>
            </div>
          )}
          {children}
        </div>
      </main>
      <dialog className="ops-dialog ops-finder" aria-label={label} ref={jump}>
        <header>
          <Icon name="search" />
          <input
            type="search"
            aria-label={label}
            className="input"
            placeholder={zh ? "搜索页面、手机号、礼品卡…" : "Find a page…"}
            value={term}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) {
                e.preventDefault();
                jump.current?.close();
                router.push(results[0][0]);
              }
            }}
          />
          <button aria-label={zh ? "关闭" : "Close"} onClick={() => jump.current?.close()}>
            <Icon name="close" />
          </button>
        </header>
        <div className="ops-finder-items">
          {results.map(([href, name, icon]) => (
            <Link key={href} href={href} prefetch={false} onClick={() => jump.current?.close()}>
              <Icon name={icon} />
              {name}
            </Link>
          ))}
          {!results.length && <p className="muted">{zh ? "没有匹配的页面" : "No matching pages"}</p>}
        </div>
        <footer>
          <Link href="/" onClick={() => jump.current?.close()}>
            {zh ? "查看商城" : "Store"}
          </Link>
          <LanguageSwitch />
          <ThemeToggle />
          <LogoutButton compact />
        </footer>
      </dialog>
    </div>
  );
}

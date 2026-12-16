"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { useDict } from "./LocaleProvider";

export function AdminWorkspace({
  children,
  totpEnabled,
  totpBlocked,
  paymentAccountsEnabled,
}: {
  children: ReactNode;
  totpEnabled: boolean;
  totpBlocked: boolean;
  paymentAccountsEnabled: boolean;
}) {
  const t = useDict();
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  const links = [
    { href: "/admin", label: t.admin.overview },
    { href: "/admin/analytics", label: t.admin.analytics },
    { href: "/admin/orders", label: t.admin.orders },
    { href: "/admin/products", label: t.admin.products },
    { href: "/admin/ai-accounts", label: t.admin.aiAccounts.title },
    ...(paymentAccountsEnabled ? [{href:"/admin/mailboxes",label:"邮箱管理"}] : []),
    ...(paymentAccountsEnabled ? [{ href: "/admin/payment-accounts", label: t.admin.paymentAccounts.title }] : []),
    { href: "/admin/users", label: t.admin.users },
    { href: "/admin/audit", label: t.admin.audit },
    { href: "/admin/tickets", label: t.admin.tickets },
    { href: "/admin/blog", label: t.admin.blog },
    { href: "/admin/coupons", label: t.admin.coupons },
    { href: "/admin/faq", label: t.admin.faq },
    { href: "/admin/settings", label: t.admin.settings },
    { href: "/admin/security", label: t.admin.security },
  ];
  const currentHref = links.find(({ href }) => path === href || (href !== "/admin" && path?.startsWith(`${href}/`)))?.href;

  useEffect(() => {
    const rail = nav.current;
    const activeLink = rail?.querySelector('[aria-current="page"]');
    if (!rail || !activeLink || rail.scrollWidth <= rail.clientWidth) return;

    const railLeft = rail.getBoundingClientRect().left + rail.clientLeft;
    const railRight = railLeft + rail.clientWidth;
    const link = activeLink.getBoundingClientRect();
    if (link.left < railLeft) rail.scrollLeft += link.left - railLeft;
    else if (link.right > railRight) rail.scrollLeft += link.right - railRight;
  }, [currentHref]);

  return (
    <div className="admin-shell">
      <nav ref={nav} className="card side-nav" aria-label={t.admin.title}>
        {links.map(({ href, label }) => (
          <Link
            key={href} href={href}
            className={href === currentHref ? "active" : undefined}
            aria-current={href === currentHref ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="stack">
        {!totpEnabled && (
          <div className="alert alert-mock" role="status">
            {totpBlocked ? t.admin.totpMustEnroll : t.admin.totpEncourage}
            {currentHref !== "/admin/security" && (
              <>{" "}<Link href="/admin/security" className="text-link">{t.admin.totpSetupLink}</Link></>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

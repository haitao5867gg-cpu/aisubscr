"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useDict } from "@/components/LocaleProvider";
import { LogoutButton } from "./LogoutButton";
import { ThemeToggle } from "./ThemeToggle";
import { LanguageSwitch } from "./LanguageSwitch";
import { ShopIcon } from "./ShopIcon";

export function ShopHeader({
  siteName,
  cartCount,
  loggedIn,
  isAdmin,
  displayName,
}: {
  siteName: string;
  cartCount: number;
  loggedIn: boolean;
  isAdmin: boolean;
  displayName?: string | null;
}) {
  const t = useDict();
  const path = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [path]);

  const links = [
    { href: "/", label: t.nav.home, active: path === "/" },
    { href: "/products", label: t.nav.products, active: path.startsWith("/products") },
    { href: "/orders", label: t.nav.orders, active: path.startsWith("/orders") },
    { href: "/tickets", label: t.nav.tickets, active: path === "/tickets" || path.startsWith("/tickets/") },
    { href: "/help", label: t.help.title, active: path === "/help" || path.startsWith("/help/") || path.startsWith("/blog") },
  ];

  return (
    <header
      className="site-header store-header"
      onBlur={(event) => {
        if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false);
          menuButton.current?.focus();
        }
      }}
    >
      <div className="container header-bar">
        <Link href="/" className="brand store-brand" onClick={() => setOpen(false)}>
          <span className="brand-mark" aria-hidden="true">A</span>
          <span className="brand-name">{siteName}</span>
        </Link>
        <nav className="header-nav" aria-label={t.common.primaryNav}>
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="nav-link" aria-current={link.active ? "page" : undefined}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="header-spacer" />
        <div className="header-tools">
          <div className="header-preferences desk-only">
            <LanguageSwitch />
            <ThemeToggle />
          </div>
          <Link href="/cart" className="header-icon-link" aria-label={t.nav.cart} title={t.nav.cart} aria-current={path === "/cart" ? "page" : undefined} onClick={() => setOpen(false)}>
            <ShopIcon name="bag" />
            {cartCount > 0 && <span className="count-pill" aria-hidden="true">{cartCount}</span>}
          </Link>
          <Link
            href={loggedIn ? "/account" : "/login?next=/account"}
            className="header-icon-link mobile-account-link"
            aria-label={loggedIn ? t.nav.account : t.nav.login}
            title={loggedIn ? t.nav.account : t.nav.login}
            aria-current={loggedIn && path.startsWith("/account") ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            <ShopIcon name="account" />
          </Link>
          {loggedIn ? (
            <>
              <Link href="/account" className="btn btn-secondary header-account desk-only" title={displayName ?? undefined} aria-current={path.startsWith("/account") ? "page" : undefined}>
                <ShopIcon name="account" /> {t.nav.account}
              </Link>
              {isAdmin && <Link href="/admin" className="nav-link desk-only">{t.nav.admin}</Link>}
              <span className="desk-only"><LogoutButton compact /></span>
            </>
          ) : (
            <>
              <Link href="/login" className="nav-link desk-only" aria-current={path === "/login" ? "page" : undefined}>{t.nav.login}</Link>
              <Link href="/register" className="btn btn-primary header-account desk-only">{t.nav.register}</Link>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost menu-btn"
            ref={menuButton}
            aria-expanded={open}
            aria-controls={open ? "store-navigation" : undefined}
            aria-label={open ? t.common.close : t.common.menu}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              setOpen((value) => !value);
            }}
          >
            <ShopIcon name={open ? "close" : "menu"} />
          </button>
        </div>
      </div>
      {open && (
        <>
          <div
            className="mobile-drawer-backdrop"
            aria-hidden="true"
            onClick={() => {
              setOpen(false);
              menuButton.current?.focus();
            }}
          />
          <nav id="store-navigation" className="mobile-drawer" aria-label={t.common.primaryNav}>
            {links.map((link) => (
              <Link key={link.href} href={link.href} aria-current={link.active ? "page" : undefined} onClick={() => setOpen(false)}>{link.label}</Link>
            ))}
            <Link href="/contact" aria-current={path === "/contact" ? "page" : undefined} onClick={() => setOpen(false)}>{t.ticket.fab}</Link>
            {loggedIn ? (
              <>
                <Link href="/account" onClick={() => setOpen(false)}>{t.nav.account}</Link>
                {isAdmin && <Link href="/admin" onClick={() => setOpen(false)}>{t.nav.admin}</Link>}
                <LogoutButton />
              </>
            ) : (
              <>
                <Link href="/login" onClick={() => setOpen(false)}>{t.nav.login}</Link>
                <Link href="/register" className="btn btn-primary" onClick={() => setOpen(false)}>{t.nav.register}</Link>
              </>
            )}
            <div className="drawer-preferences">
              <LanguageSwitch />
              <ThemeToggle />
            </div>
          </nav>
        </>
      )}
    </header>
  );
}

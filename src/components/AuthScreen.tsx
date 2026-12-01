import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Dict } from "@/i18n";
import { ShopIcon } from "./ShopIcon";
import heroArtwork from "../../public/brand/subscription-workspace.webp";

export function AuthScreen({
  t,
  title,
  description,
  alternate,
  children,
}: {
  t: Dict;
  title: string;
  description: string;
  alternate: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className="store-auth">
      <aside className="auth-feature" aria-label={t.nav.account}>
        <div className="auth-feature-copy">
          <span className="service-icon"><ShopIcon name="account" /></span>
          <strong>{t.nav.account}</strong>
          <p>{t.storefront.accountLead}</p>
        </div>
        <div className="auth-feature-art" aria-hidden="true">
          <Image src={heroArtwork} alt="" fill unoptimized />
        </div>
      </aside>
      <section className="auth-form-shell" aria-labelledby="auth-title">
        <div className="auth-heading">
          <h1 className="page-title" id="auth-title">{title}</h1>
          <p>{description}</p>
        </div>
        {children}
        <Link href={alternate.href} className="auth-alternate text-link">{alternate.label}</Link>
      </section>
    </div>
  );
}

import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/AdminWorkspace";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { getAdminPageContext } from "@/lib/admin-page";
import { pageMeta } from "@/lib/seo";
import { isStaging } from "@/lib/site";
import { Workspace } from "@/components/admin/Workspace";
import "./workspace.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.admin.title, description: t.admin.lead, path: "/admin", index: false });
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [{ totp }, locale] = await Promise.all([getAdminPageContext(), getLocale()]);
  const t = getDict(locale);

  if (isStaging()) return (
    <>
      <a className="skip-link" href="#main">{t.common.skipToContent}</a>
      <Workspace totpEnabled={totp.enabled} totpBlocked={totp.blocked}>{children}</Workspace>
    </>
  );

  return (
    <>
      <a className="skip-link" href="#main">
        {t.common.skipToContent}
      </a>
      <Header />
      <main id="main" className="container main-pad" style={{ paddingTop: "1.5rem", minHeight: "70vh" }}>
        <AdminWorkspace totpEnabled={totp.enabled} totpBlocked={totp.blocked}>
          {children}
        </AdminWorkspace>
      </main>
      <Footer />
    </>
  );
}

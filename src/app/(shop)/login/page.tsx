import type { Metadata } from "next";
import { AuthForm } from "@/components/AuthForm";
import { AuthScreen } from "@/components/AuthScreen";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { accountReturnPath } from "@/lib/account-return";
import { pageMeta } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.loginTitle, description: t.seo.loginDescription, path: "/login" });
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const t = getDict(await getLocale());
  const { next } = await searchParams;
  const dest = accountReturnPath(next);

  return (
    <AuthScreen
      t={t}
      title={t.auth.loginTitle}
      description={t.storefront.signInLead}
      alternate={{ href: "/register?next=" + encodeURIComponent(dest), label: t.auth.noAccount }}
    >
      <AuthForm mode="login" next={dest} />
    </AuthScreen>
  );
}

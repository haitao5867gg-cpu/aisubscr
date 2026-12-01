import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";
import { AuthScreen } from "@/components/AuthScreen";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { accountReturnPath } from "@/lib/account-return";
import { pageMeta } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.forgotTitle, description: t.seo.forgotDescription, path: "/forgot-password" });
}

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const t = getDict(await getLocale());
  const { next } = await searchParams;
  const dest = accountReturnPath(next);
  const loginHref = "/login?next=" + encodeURIComponent(dest);

  return (
    <AuthScreen
      t={t}
      title={t.auth.forgotTitle}
      description={t.auth.forgotLead}
      alternate={{ href: loginHref, label: t.auth.backToLogin }}
    >
      <ForgotPasswordForm loginHref={loginHref} next={dest} />
    </AuthScreen>
  );
}

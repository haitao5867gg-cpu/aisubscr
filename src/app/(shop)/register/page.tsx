import type { Metadata } from "next";
import { AuthForm } from "@/components/AuthForm";
import { AuthScreen } from "@/components/AuthScreen";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { normalizeEmail } from "@/lib/email";
import { accountReturnPath } from "@/lib/account-return";
import { pageMeta } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.registerTitle, description: t.seo.registerDescription, path: "/register" });
}

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; email?: string | string[] }>;
}) {
  const t = getDict(await getLocale());
  const { next, email } = await searchParams;
  const dest = accountReturnPath(next);
  const initialEmail = typeof email === "string" && email.length <= 254 ? normalizeEmail(email) : "";

  return (
    <AuthScreen
      t={t}
      title={t.auth.registerTitle}
      description={t.storefront.signUpLead}
      alternate={{ href: "/login?next=" + encodeURIComponent(dest), label: t.auth.hasAccount }}
    >
      <AuthForm mode="register" next={dest} initialEmail={initialEmail} />
    </AuthScreen>
  );
}

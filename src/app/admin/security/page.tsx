import { AdminTotpForm } from "@/components/AdminTotpForm";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { getAdminPageContext } from "@/lib/admin-page";

export const dynamic = "force-dynamic";

export default async function AdminSecurityPage() {
  const [{ totp: state }, locale] = await Promise.all([getAdminPageContext(), getLocale()]);
  const t = getDict(locale);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">{t.admin.security}</h1>
        <p className="page-desc">{state.blocked ? t.admin.totpMustEnroll : t.admin.totpLead}</p>
      </div>
      <AdminTotpForm enabled={state.enabled} required={state.required} />
    </div>
  );
}

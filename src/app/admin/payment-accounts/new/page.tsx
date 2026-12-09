import Link from "next/link";
import { notFound } from "next/navigation";
import { PaymentAccountForm } from "@/components/PaymentAccountForm";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { requireAdminPage } from "@/lib/admin-page";
import { isStaging } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function NewPaymentAccountPage() {
  if (!isStaging()) notFound();
  await requireAdminPage();
  const m = getDict(await getLocale()).admin.paymentAccounts;
  return (
    <div className="stack">
      <Link href="/admin/payment-accounts" className="text-link">{m.back}</Link>
      <h1 className="page-title">{m.newAccount}</h1>
      <PaymentAccountForm />
    </div>
  );
}

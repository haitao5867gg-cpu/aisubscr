import Link from "next/link";
import { notFound } from "next/navigation";
import { PaymentAccountBindingControl } from "@/components/PaymentAccountBindingControl";
import { PaymentAccountForm } from "@/components/PaymentAccountForm";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { requireAdminPage } from "@/lib/admin-page";
import { readPaymentAccount } from "@/lib/payment-accounts";
import { isStaging } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function PaymentAccountPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isStaging()) notFound();
  await requireAdminPage();
  const [account, locale] = await Promise.all([params.then(({ id }) => readPaymentAccount(id)), getLocale()]);
  if (!account) notFound();
  const m = getDict(locale).admin.paymentAccounts;

  return (
    <div className="stack">
      <Link href="/admin/payment-accounts" className="text-link">{m.back}</Link>
      <h1 className="page-title payment-account-reference">{account.email}</h1>
      <section className="stack">
        <h2>{m.accountDetails}</h2>
        <PaymentAccountForm key={account.id} account={account} />
      </section>
      <section className="stack">
        <div className="row payment-account-heading">
          <h2>{m.bindings}</h2>
          <Link className="text-link" href={`/admin/audit?paymentAccount=${account.id}`}>{m.bindingHistory}</Link>
        </div>
        <div className="payment-account-slots">
          {(["CLAUDE", "GPT"] as const).map((service) => {
            const current = account.bindings.find((binding) => binding.service === service)?.aiAccount;
            return <PaymentAccountBindingControl key={`${account.id}-${service}-${current?.id ?? ""}`} accountId={account.id} service={service} current={current} />;
          })}
        </div>
      </section>
    </div>
  );
}

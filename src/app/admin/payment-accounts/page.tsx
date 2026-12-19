import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/admin-page";
import { listPaymentAccounts, readPaymentAccount } from "@/lib/payment-accounts";
import { prisma } from "@/lib/db";
import { isStaging } from "@/lib/site";
import { StoreInventory } from "@/components/StoreInventory";
import "./inventory.css";

export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!isStaging()) notFound();
  await requireAdminPage();
  const params = await searchParams;
  const id = typeof params.item === "string" ? params.item : "";
  const [data, account] = await Promise.all([
    listPaymentAccounts(params),
    id ? readPaymentAccount(id) : null,
  ]);
  if (id && !account) notFound();
  const ledger =
    id && params.tab === "ledger"
      ? await prisma.paymentEntry.findMany({
          where: { accountId: id },
          orderBy: { id: "desc" },
          include: { giftCard: { select: { id: true, stockNo: true } } },
        })
      : [];
  const history =
    id && params.tab === "history"
      ? await prisma.auditLog.findMany({
          where: { targetType: "payment_account", targetId: id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })
      : [];
  function summary(json: string | null) {
    const value = JSON.parse(json || "{}");
    return {
      status: value.status,
      region: value.region,
      balance: value.balance,
      service: value.service,
      reference: value.aiAccount?.accountRef,
    } as Record<string, string | undefined>;
  }
  return (
    <StoreInventory
      data={data}
      account={account}
      entries={ledger}
      history={history.map((h) => ({
        id: h.id,
        time: h.createdAt,
        actor: h.actorEmail,
        action: h.action.split(".").pop()!,
        before: summary(h.beforeJson),
        after: summary(h.afterJson),
      }))}
    />
  );
}

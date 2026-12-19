import { notFound } from "next/navigation";
import { isStaging } from "@/lib/site";
import { requireAdminPage } from "@/lib/admin-page";
import { resourceInventory, type InventoryParams } from "@/lib/operations/inventory";
import { ResourceConsole } from "@/components/admin/ResourceConsole";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<InventoryParams> }) {
  if (!isStaging()) notFound();
  await requireAdminPage();
  const params = await searchParams;
  const kind = params.kind === "phone" || params.kind === "recovery" ? params.kind : "ip";
  return <ResourceConsole key={JSON.stringify(params)} data={await resourceInventory(kind, params)} />;
}

import { AdminAiAccountInventory } from "@/components/AdminAiAccountInventory";
import { readAdminAiAccountInventory, type AiAccountInventoryParams } from "@/lib/admin-ai-account-inventory";
import { requireAdminPage } from "@/lib/admin-page";

export const dynamic = "force-dynamic";

export default async function AdminAiAccountsPage({ searchParams }: { searchParams: Promise<AiAccountInventoryParams> }) {
  await requireAdminPage();
  const inventory = await readAdminAiAccountInventory(await searchParams);
  return <AdminAiAccountInventory key={inventory.requestQuery} initial={inventory} />;
}

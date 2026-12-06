"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";

export async function refreshAiAccountInventory() {
  await requireAdmin();
  revalidatePath("/admin/ai-accounts");
}

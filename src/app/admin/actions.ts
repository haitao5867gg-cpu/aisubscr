"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";

type AdminListPath = "/admin/products" | "/admin/ai-accounts";

export async function refreshAdminList(path: AdminListPath) {
  await requireAdmin();
  if (path !== "/admin/products" && path !== "/admin/ai-accounts") throw new Error("Invalid admin list");
  revalidatePath(path);
}

import { requireAdminPage } from "@/lib/admin-page";
import { AdminProductList } from "@/components/AdminProductList";
import { accountStockForProducts } from "@/lib/account-stock";
import { prisma } from "@/lib/db";
import { catalogOrderBy } from "@/lib/catalog";
import { isStaging } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function AdminProductsPage() {
  await requireAdminPage();
  const products = await accountStockForProducts(await prisma.product.findMany({ orderBy: catalogOrderBy }));
  return <AdminProductList initialProducts={products} staging={isStaging()} />;
}

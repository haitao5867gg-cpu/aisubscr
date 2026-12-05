import { NextResponse } from "next/server";
import { accountStockForProducts } from "@/lib/account-stock";
import { catalogOrderBy } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { completeAccountOffer } from "@/lib/offer-terms";
import { salesMode } from "@/lib/payments";

export async function GET() {
  const rows = await prisma.product.findMany({ where: { active: true }, orderBy: catalogOrderBy });
  const products = await accountStockForProducts(salesMode() === "LIVE" ? rows.filter(completeAccountOffer) : rows);
  return NextResponse.json({ products });
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { inStock, lineQuantity, MAX_LINE_QUANTITY } from "@/lib/catalog";
import { readCart } from "@/lib/cart";
import { checkoutMethods, salesMode } from "@/lib/payments";
import { getSession } from "@/lib/session";
import { accountStockForProducts } from "@/lib/account-stock";
import { prisma } from "@/lib/db";
import { completeAccountOffer } from "@/lib/offer-terms";

async function readCartProduct(id: string) {
  const product = await prisma.product.findFirst({ where: { id, active: true } });
  if (!product || (salesMode() === "LIVE" && !completeAccountOffer(product))) return null;
  return (await accountStockForProducts([product]))[0];
}

export async function GET() {
  const session = await getSession();
  return NextResponse.json(await readCart(session.cart || []));
}

const addSchema = z.object({
  productId: z.string().trim().min(1).max(80),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY).default(1),
});

export async function POST(req: NextRequest) {
  const t = getDict(await getLocale());
  const session = await getSession();
  if (!checkoutMethods().length) return NextResponse.json({ error: t.payment.notReady }, { status: 503 });
  const parsed = addSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t.shop.cartUpdateFailed }, { status: 400 });
  const body = parsed.data;
  const product = await readCartProduct(body.productId);
  if (!product) return NextResponse.json({ error: t.shop.productMissing }, { status: 404 });
  const cart = session.cart || [];
  const existing = cart.find((c) => c.productId === body.productId);
  const nextQuantity = (existing?.quantity ?? 0) + body.quantity;
  if (lineQuantity(nextQuantity) === null) {
    return NextResponse.json({ error: t.shop.invalidQuantity }, { status: 400 });
  }
  if (!inStock(product, nextQuantity)) {
    return NextResponse.json({ error: t.shop.outOfStock }, { status: 400 });
  }
  if (existing) existing.quantity += body.quantity;
  else cart.push({ productId: body.productId, quantity: body.quantity });
  session.cart = cart;
  await session.save();
  return NextResponse.json({ ok: true, cart });
}

export async function PUT(req: NextRequest) {
  const t = getDict(await getLocale());
  const session = await getSession();
  const parsed = z
    .object({ productId: z.string().trim().min(1).max(80), quantity: z.number().int().min(0).max(MAX_LINE_QUANTITY) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t.shop.invalidQuantity }, { status: 400 });
  const body = parsed.data;
  let cart = session.cart || [];
  if (body.quantity === 0) cart = cart.filter((c) => c.productId !== body.productId);
  else {
    const product = await readCartProduct(body.productId);
    if (!product) return NextResponse.json({ error: t.shop.productMissing }, { status: 404 });
    if (!inStock(product, body.quantity)) {
      return NextResponse.json({ error: t.shop.outOfStock }, { status: 400 });
    }
    const existing = cart.find((c) => c.productId === body.productId);
    if (existing) existing.quantity = body.quantity;
  }
  session.cart = cart;
  await session.save();
  const { lines } = await readCart(cart);
  return NextResponse.json({ ok: true, cart, lines });
}

export async function DELETE() {
  const session = await getSession();
  session.cart = [];
  await session.save();
  return NextResponse.json({ ok: true });
}

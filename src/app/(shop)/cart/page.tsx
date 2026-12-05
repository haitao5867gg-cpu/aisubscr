import type { Metadata } from "next";
import { CartView } from "@/components/CartView";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { readCart } from "@/lib/cart";
import { checkoutMethods } from "@/lib/payments";
import { pageMeta } from "@/lib/seo";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.cartTitle, description: t.seo.cartDescription, path: "/cart" });
}

export default async function CartPage() {
  const session = await getSession();
  const { lines } = await readCart(session.cart || []);
  const methods = checkoutMethods();
  return (
    <CartView
      initialLines={lines}
      loggedIn={Boolean(session.isLoggedIn && session.userId)}
      email={session.email}
      demo={methods.includes("MOCK")}
      canCheckout={methods.length > 0}
    />
  );
}

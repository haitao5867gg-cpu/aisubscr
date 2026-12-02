"use client";

import { createContext, useCallback, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { CheckoutLine } from "@/lib/checkout";

const CartActionsContext = createContext<{
  lines: CheckoutLine[];
  replaceLines: (lines: CheckoutLine[]) => void;
  reload: () => Promise<void>;
  busy: boolean;
  run: (action: () => Promise<void>) => void;
} | null>(null);

export function CartActions({ initialLines, children }: { initialLines: CheckoutLine[]; children: ReactNode }) {
  const router = useRouter();
  const [lines, setLines] = useState(initialLines);
  const revision = useRef(0);
  const running = useRef(false);
  const [busy, startTransition] = useTransition();

  const replaceLines = useCallback((next: CheckoutLine[]) => {
    revision.current += 1;
    setLines(next);
  }, []);

  const reload = useCallback(async () => {
    const startingRevision = revision.current;
    const response = await fetch("/api/cart", { cache: "no-store", signal: AbortSignal.timeout(12_000) });
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.lines)) throw new Error("CART_RELOAD_FAILED");
    if (revision.current !== startingRevision) return;
    replaceLines(data.lines);
    router.refresh();
  }, [replaceLines, router]);

  function run(action: () => Promise<void>) {
    if (running.current || busy) return;
    running.current = true;
    startTransition(async () => {
      try {
        await action();
      } finally {
        running.current = false;
      }
    });
  }

  return <CartActionsContext.Provider value={{ lines, replaceLines, reload, busy, run }}>{children}</CartActionsContext.Provider>;
}

export function useCartActions() {
  const actions = useContext(CartActionsContext);
  if (!actions) throw new Error("CartActions provider is required");
  return actions;
}

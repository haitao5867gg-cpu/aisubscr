"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDict, useLocale } from "./LocaleProvider";
import type { PaymentAccountDetails } from "@/lib/payment-accounts";
import { paymentAccountRequest } from "@/lib/payment-account-client";
// Give each successful mutation a fresh server render, including consecutive
// edits inside the same open drawer. Preserve filters and scroll position.
export function useStoreRefresh() {
  const router = useRouter();
  return (closeDrawer = false) => {
    const url = new URL(window.location.href);
    if (url.pathname !== "/admin/payment-accounts") {
      router.refresh();
      return;
    }
    if (closeDrawer) {
      for (const key of ["tab", "item", "service"]) url.searchParams.delete(key);
    }
    url.searchParams.set("rev", crypto.randomUUID());
    router.replace(url.pathname + url.search, { scroll: false });
  };
}

export function useStoreText() {
  const locale = useLocale();
  return (zh: string, en: string) => (locale === "zh" ? zh : en);
}
export const operationsPath = "/api/admin/payment-accounts/operations";
export function StoreFields({ account: a }: { account?: PaymentAccountDetails }) {
  const l = useStoreText(),
    t = useDict();
  const [error, setError] = useState("");
  const [contact, setContact] = useState<{ phone: string | null; recovery: string | null } | null>(null);
  async function reveal() {
    try {
      setContact(
        await (
          await paymentAccountRequest(operationsPath, t.admin.actionFailed, "POST", {
            op: "contacts",
            id: a?.id,
          })
        ).json(),
      );
    } catch {
      setError(t.admin.actionFailed);
    }
  }
  return (
    <>
      <label className="label">
        {l("两步验证", "Two-step verification")}
        <select className="input" name="twoFactor" defaultValue={a?.twoFactor ?? "UNKNOWN"}>
          <option value="UNKNOWN">{l("未知", "Unknown")}</option>
          <option value="ON">{l("已开启", "Enabled")}</option>
          <option value="OFF">{l("未开启", "Disabled")}</option>
        </select>
      </label>
      <label className="label">
        {l("采购来源", "Supplier")}
        <input className="input" name="source" maxLength={120} defaultValue={a?.source ?? ""} />
      </label>
      <label className="label">
        {l("采购日期", "Purchase date")}
        <input type="date" name="purchasedAt" className="input" defaultValue={a?.purchasedAt ?? ""} />
      </label>
      <label className="label">
        {l("采购成本", "Cost")}
        <input name="cost" inputMode="decimal" className="input" defaultValue={a?.cost ?? ""} />
      </label>
      <label className="label">
        {l("采购币种", "Cost currency")}
        <input
          name="costCurrency"
          className="input"
          list="store-currencies"
          maxLength={3}
          defaultValue={a?.costCurrency ?? ""}
        />
      </label>
      {a && !contact ? (
        <button type="button" className="btn btn-secondary" onClick={reveal}>
          {l("查看辅助邮箱和手机号", "Reveal recovery email and phone")}
        </button>
      ) : (
        <>
          <label className="label">
            {l("辅助邮箱", "Recovery email")}
            <input
              type="email"
              name="recovery"
              className="input"
              autoComplete="off"
              defaultValue={contact?.recovery ?? ""}
            />
          </label>
          <label className="label">
            {l("绑定手机号", "Phone")}
            <input
              type="tel"
              name="phone"
              className="input"
              autoComplete="off"
              defaultValue={contact?.phone ?? ""}
            />
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

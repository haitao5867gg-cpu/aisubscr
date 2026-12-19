"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { paymentAccountRequest } from "@/lib/payment-account-client";
import { resourceStates } from "@/lib/operations/shared";
import type { Mutation } from "@/lib/operations/input";
import { useClientReady } from "../useClientReady";

// Browser and server ICU versions can have different currency tables.
export function CurrencyCodes({ id }: { id: string }) {
  const ready = useClientReady();
  return (
    <datalist id={id}>
      {ready && Intl.supportedValuesOf("currency").map((v) => <option key={v}>{v}</option>)}
    </datalist>
  );
}

export async function sendResource<T = { id: string }>(body: Mutation): Promise<T> {
  const response = await paymentAccountRequest(
    "/api/admin/resources",
    "提交失败，请刷新后重试",
    "POST",
    body,
  );
  return response.json();
}

export function Drawer({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="ops-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" aria-label="关闭" onClick={close} disabled={busy}>
          <Icon name="close" size={20} />
        </button>
      </header>
      <div className="stack ops-body">{children}</div>
    </dialog>
  );
}
export function Status({ value, label }: { value: string; label?: string }) {
  return (
    <span className="ops-pill" data-tone={value}>
      {label ?? resourceStates[value] ?? value}
    </span>
  );
}
export function Empty({
  icon,
  title,
  children,
  description,
}: {
  icon: IconName;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="ops-empty">
      <span>
        <Icon name={icon} size={26} />
      </span>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {children}
    </div>
  );
}

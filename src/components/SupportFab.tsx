"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useDict } from "@/components/LocaleProvider";
import { ShopIcon } from "./ShopIcon";

export function SupportFab({ supportEmail, supportHours }: { supportEmail?: string; supportHours?: string }) {
  const t = useDict();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  function closeOnEscape(event: KeyboardEvent) {
    if (!open || event.key !== "Escape") return;
    setOpen(false);
    toggle.current?.focus();
  }

  return (
    <>
      <button
        type="button"
        className="fab-support"
        aria-label={t.ticket.fab}
        aria-expanded={open}
        aria-controls={open ? "support-shortcuts" : undefined}
        ref={toggle}
        onKeyDown={closeOnEscape}
        onClick={() => setOpen((value) => !value)}
      >
        <ShopIcon name={open ? "close" : "chat"} />
      </button>
      {open && (
        <aside id="support-shortcuts" className="fab-panel stack" aria-label={t.ticket.fab} onKeyDown={closeOnEscape}>
          <div>
            <strong>{t.help.title}</strong>
            <p className="muted">{t.storefront.helpLead}</p>
          </div>
          {supportEmail && <a href={"mailto:" + supportEmail} className="text-link">{supportEmail}</a>}
          {supportHours && <p className="muted">{t.support.hours} {supportHours}</p>}
          <div className="row">
            <Link href="/help" className="btn btn-primary" onClick={() => setOpen(false)}>{t.help.title}</Link>
            <Link href="/tickets" className="btn btn-secondary" onClick={() => setOpen(false)}>{t.nav.tickets}</Link>
          </div>
        </aside>
      )}
    </>
  );
}

"use client";

import { useId, useRef, useState } from "react";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";
import { TICKET_CATEGORIES, type TicketCategory } from "@/lib/tickets";
import { TicketAttachmentField, type TicketUpload } from "./TicketAttachmentField";

export function TicketForm({
  orderId,
  orders = [],
}: {
  orderId?: string;
  orders?: { id: string; orderNo: string }[];
}) {
  const t = useDict();
  const ready = useClientReady();
  const errorId = useId();
  const subjectInput = useRef<HTMLInputElement>(null);
  const bodyInput = useRef<HTMLTextAreaElement>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<TicketCategory>(orderId ? "order" : "other");
  const [linkedOrder, setLinkedOrder] = useState(orderId ?? "");
  const [attachments, setAttachments] = useState<TicketUpload[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [invalidField, setInvalidField] = useState<"subject" | "body" | null>(null);
  const busy = saving || uploading;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setError("");
    setInvalidField(null);
    const title = subject.trim();
    const details = body.trim();
    if (!title || !details) {
      setError(t.common.fieldRequired);
      if (!title) {
        setInvalidField("subject");
        subjectInput.current?.focus();
      } else {
        setInvalidField("body");
        bodyInput.current?.focus();
      }
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: title,
          body: details,
          category,
          ...(linkedOrder ? { orderId: linkedOrder } : {}),
          ...(attachments.length ? { attachments: attachments.map((item) => item.url) } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      const ticketId = typeof data.ticket?.id === "string" ? data.ticket.id : "";
      if (response.ok && ticketId) {
        window.location.assign("/tickets/" + encodeURIComponent(ticketId));
        return;
      }
      setError(typeof data.error === "string" && data.error ? data.error : t.shop.ticketFailed);
    } catch {
      setError(t.common.requestFailed);
    }
    setSaving(false);
  }

  return (
    <form method="post" className="card stack form-card" noValidate aria-busy={!ready || busy} onSubmit={submit}>
      <h2>{t.order.createTicket}</h2>
      <div>
        <label className="label" htmlFor="ticket-subject">{t.ticket.subject}</label>
        <input
          id="ticket-subject"
          name="subject"
          className="input"
          required
          maxLength={120}
          ref={subjectInput}
          aria-invalid={invalidField === "subject" || undefined}
          aria-describedby={invalidField === "subject" ? errorId : undefined}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="ticket-category">{t.ticket.category}</label>
        <select id="ticket-category" className="select" value={category} onChange={(event) => setCategory(event.target.value as TicketCategory)}>
          {TICKET_CATEGORIES.map((item) => <option key={item} value={item}>{t.ticket.categories[item]}</option>)}
        </select>
      </div>
      {!orderId && orders.length > 0 && (
        <div>
          <label className="label" htmlFor="ticket-order">{t.ticket.order}</label>
          <select id="ticket-order" className="select" value={linkedOrder} onChange={(event) => setLinkedOrder(event.target.value)}>
            <option value="">{t.ticket.noOrder}</option>
            {orders.map((order) => <option key={order.id} value={order.id}>{order.orderNo}</option>)}
          </select>
        </div>
      )}
      <div>
        <label className="label" htmlFor="ticket-body">{t.ticket.body}</label>
        <textarea
          id="ticket-body"
          name="body"
          className="textarea"
          required
          maxLength={4000}
          ref={bodyInput}
          aria-invalid={invalidField === "body" || undefined}
          aria-describedby={invalidField === "body" ? errorId : undefined}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </div>
      <TicketAttachmentField
        inputId="ticket-files"
        items={attachments}
        disabled={!ready || saving}
        uploading={uploading}
        onChange={setAttachments}
        onUploadingChange={setUploading}
      />
      {error && <div id={errorId} className="alert alert-danger" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={!ready || busy} type="submit">
        {saving ? t.common.loading : t.common.submit}
      </button>
    </form>
  );
}

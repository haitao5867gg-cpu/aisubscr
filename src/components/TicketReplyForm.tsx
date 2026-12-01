"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";
import { TicketAttachmentField, type TicketUpload } from "./TicketAttachmentField";

export function TicketReplyForm({ ticketId, admin = false }: { ticketId: string; admin?: boolean }) {
  const t = useDict();
  const ready = useClientReady();
  const router = useRouter();
  const hintId = useId();
  const errorId = useId();
  const bodyInput = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [attachments, setAttachments] = useState<TicketUpload[]>([]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [invalidBody, setInvalidBody] = useState(false);
  const busy = sending || uploading;
  const fieldId = "reply-" + ticketId;
  const url = (admin ? "/api/admin/tickets/" : "/api/tickets/") + ticketId + "/reply";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setError("");
    setInvalidBody(false);
    const reply = body.trim();
    if (!reply) {
      setInvalidBody(true);
      setError(t.common.fieldRequired);
      bodyInput.current?.focus();
      return;
    }

    setSending(true);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: reply,
          ...(admin ? { internal } : {}),
          ...(attachments.length ? { attachments: attachments.map((item) => item.url) } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" && data.error ? data.error : t.shop.replyFailed);
        return;
      }
      setBody("");
      setInternal(false);
      setAttachments([]);
      router.refresh();
    } catch {
      setError(t.common.requestFailed);
    } finally {
      setSending(false);
    }
  }

  return (
    <form method="post" className="stack" noValidate aria-busy={!ready || busy} onSubmit={submit}>
      <label className="label" htmlFor={fieldId}>{admin && internal ? t.ticket.internal : t.ticket.reply}</label>
      <textarea
        id={fieldId}
        name="body"
        className="textarea"
        required
        maxLength={4000}
        ref={bodyInput}
        aria-invalid={invalidBody || undefined}
        aria-describedby={invalidBody ? errorId + " " + hintId : hintId}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      <p id={hintId} className="ticket-upload-hint">{admin && internal ? t.ticket.internalHint : t.ticket.replyHint}</p>
      {admin && (
        <label className="row">
          <input type="checkbox" checked={internal} disabled={sending} onChange={(event) => setInternal(event.target.checked)} />
          {t.ticket.internal}
        </label>
      )}
      <TicketAttachmentField
        inputId={fieldId + "-files"}
        items={attachments}
        disabled={!ready || sending}
        uploading={uploading}
        onChange={setAttachments}
        onUploadingChange={setUploading}
      />
      {error && <div id={errorId} className="alert alert-danger" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={!ready || busy} type="submit">
        {sending ? t.common.loading : admin && internal ? t.ticket.internal : t.ticket.reply}
      </button>
    </form>
  );
}

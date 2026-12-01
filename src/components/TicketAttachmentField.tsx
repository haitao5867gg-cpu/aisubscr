"use client";

import { useId, useRef, useState } from "react";
import { useDict } from "@/components/LocaleProvider";
import { MAX_TICKET_ATTACHMENTS } from "@/lib/tickets";
import { uploadTicketImage } from "@/lib/upload-client";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";

export type TicketUpload = { url: string; name: string };

export function TicketAttachmentField({
  inputId,
  items,
  disabled,
  uploading,
  onChange,
  onUploadingChange,
}: {
  inputId: string;
  items: TicketUpload[];
  disabled: boolean;
  uploading: boolean;
  onChange: (items: TicketUpload[]) => void;
  onUploadingChange: (uploading: boolean) => void;
}) {
  const t = useDict();
  const hintId = useId();
  const errorId = useId();
  const inProgress = useRef(false);
  const [error, setError] = useState("");
  const busy = disabled || uploading;

  async function addFiles(files: File[]) {
    if (busy || inProgress.current || !files.length) return;
    const remaining = MAX_TICKET_ATTACHMENTS - items.length;
    if (remaining <= 0) {
      setError(t.ticket.attachLimit);
      return;
    }

    inProgress.current = true;
    onUploadingChange(true);
    setError(files.length > remaining ? t.ticket.attachLimit : "");
    const next = [...items];
    try {
      for (const file of files.slice(0, remaining)) {
        if (file.size > MAX_UPLOAD_BYTES) {
          setError(t.ticket.uploadInvalid);
          continue;
        }
        try {
          const url = await uploadTicketImage(file);
          next.push({ url, name: file.name });
        } catch (uploadError) {
          const message = uploadError instanceof Error && !(uploadError instanceof TypeError)
            ? uploadError.message
            : "";
          setError(message || t.common.requestFailed);
        }
      }
    } finally {
      onChange(next);
      inProgress.current = false;
      onUploadingChange(false);
    }
  }

  return (
    <div className="ticket-attachments">
      <label className="label" htmlFor={inputId}>{t.ticket.attachments}</label>
      <input
        id={inputId}
        className="input"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        disabled={busy}
        aria-describedby={error ? hintId + " " + errorId : hintId}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void addFiles(files);
        }}
      />
      <p id={hintId} className="ticket-upload-hint">{t.ticket.attachHint}</p>
      {uploading && <p className="ticket-upload-hint" role="status">{t.ticket.uploadingAttachments}</p>}
      {items.length > 0 && (
        <ul className="ticket-upload-list" role="list">
          {items.map((item) => (
            <li key={item.url}>
              <a className="text-link" href={item.url}>{item.name || t.ticket.attachmentAlt}</a>
              <button
                type="button"
                className="btn btn-ghost"
                aria-label={t.ticket.removeAttachment + " · " + item.name}
                disabled={busy}
                onClick={() => {
                  onChange(items.filter((candidate) => candidate.url !== item.url));
                  setError("");
                }}
              >
                {t.ticket.removeAttachment}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <div id={errorId} className="alert alert-danger ticket-upload-error" role="alert">{error}</div>}
    </div>
  );
}

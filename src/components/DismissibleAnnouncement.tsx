"use client";

import { useState } from "react";

export function DismissibleAnnouncement({ storageKey, label, text }: { storageKey: string; label: string; text: string }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;

  return (
    <div className="announce">
      <div className="container announce-inner">
        <p>{text}</p>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            document.cookie = `aisubscr-announce=${encodeURIComponent(storageKey)}; Path=/; Max-Age=31536000; SameSite=Lax`;
            setHidden(true);
          }}
        >
          {label}
        </button>
      </div>
    </div>
  );
}

"use client";

import { useState, type ComponentProps } from "react";
import { useDict } from "@/components/LocaleProvider";

type Props = Omit<ComponentProps<"input">, "type"> & { id: string };

export function PasswordInput({ id, ...props }: Props) {
  const t = useDict();
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-input">
      <input {...props} id={id} type={visible ? "text" : "password"} />
      <button
        type="button"
        className="btn btn-ghost password-visibility"
        aria-controls={id}
        aria-label={visible ? t.auth.hidePassword : t.auth.showPassword}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? t.auth.hide : t.auth.show}
      </button>
    </div>
  );
}

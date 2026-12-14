"use client";
import { useState, type ComponentProps } from "react";
import { Input } from "./ui";

/** Password box with a Show/Hide button. */
export function PasswordInput(p: Omit<ComponentProps<"input">, "type">) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...p} type={show ? "text" : "password"} className="pr-16" />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
        className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-muted hover:text-ink"
      >
        {show ? "Hide" : "Show"}
      </button>
    </div>
  );
}

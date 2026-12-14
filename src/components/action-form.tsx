"use client";
// Forms call server actions without resetting: entered data is kept on any error, including network failures (section 5).
// Each mounted form carries a request key so a repeated or retried save is recorded once (4.5, 7.2).
import { createContext, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/lib/action";
import { cx } from "./ui";

type Ctx = { pending: boolean; fieldErrors: Record<string, string> };
const FormCtx = createContext<Ctx>({ pending: false, fieldErrors: {} });
export const useFormState = () => useContext(FormCtx);

const newKey = () => (globalThis.crypto?.randomUUID?.() ?? String(Math.random()).slice(2) + Date.now());

export function ActionForm({
  action,
  children,
  className,
  confirm,
  resetOnSuccess,
  onSuccess,
}: {
  action: (fd: FormData) => Promise<ActionResult>;
  children: ReactNode;
  className?: string;
  confirm?: string;
  resetOnSuccess?: boolean;
  onSuccess?: (r: ActionResult) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  // Created at the first submit (not during render) and kept until a save succeeds, so a retry reuses it.
  const requestKey = useRef<string | null>(null);

  return (
    <FormCtx value={{ pending, fieldErrors: result && !result.ok ? (result.fieldErrors ?? {}) : {} }}>
      <form
        className={className}
        method="post" // if scripts fail to load, never put entered data in the URL
        onSubmit={(e) => {
          e.preventDefault();
          if (confirm && !window.confirm(confirm)) return;
          const form = e.currentTarget;
          const fd = new FormData(form);
          requestKey.current ??= newKey();
          fd.set("request_key", requestKey.current);
          start(async () => {
            try {
              const r = await action(fd);
              setResult(r);
              if (r.ok) {
                requestKey.current = null;
                if (resetOnSuccess) form.reset();
                onSuccess?.(r);
                if (r.redirect) router.push(r.redirect);
              }
            } catch {
              setResult({ ok: false, error: "Could not reach the server. Your entries are kept — check the connection and try again." });
            }
          });
        }}
      >
        {children}
        {result && (
          <div role="status" aria-live="polite" className={cx("mt-3 rounded-lg border px-3 py-2 text-sm", result.ok ? "border-success/30 bg-success/5 text-success" : "border-danger/30 bg-danger/5 text-danger")}>
            {result.ok ? result.message ?? "Saved" : result.error}
            {result.ok && result.link && (
              <a href={result.link.href} className="ml-2 underline underline-offset-2">
                {result.link.label}
              </a>
            )}
          </div>
        )}
      </form>
    </FormCtx>
  );
}

export function Submit({ children, variant = "primary", className }: { children: ReactNode; variant?: "primary" | "secondary" | "danger"; className?: string }) {
  const { pending } = useFormState();
  const v = { primary: "bg-gold text-on-gold hover:bg-gold-strong", secondary: "bg-surface text-ink border border-line-strong hover:border-gold hover:text-gold-strong", danger: "text-danger border border-danger/40 hover:bg-danger/10" }[variant];
  return (
    <button type="submit" disabled={pending} className={cx("inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors disabled:opacity-60", v, className)}>
      {pending ? "Saving…" : children}
    </button>
  );
}

export function FieldError({ name }: { name: string }) {
  const { fieldErrors } = useFormState();
  return fieldErrors[name] ? <span className="mt-1 block text-xs text-danger">{fieldErrors[name]}</span> : null;
}

/** Shown only after the server warns (for example a duplicate): the Master ticks it to save anyway. */
export function ConfirmBox({ name, label }: { name: string; label: string }) {
  const { fieldErrors } = useFormState();
  const [seen, setSeen] = useState(false);
  if (fieldErrors[name] && !seen) setSeen(true);
  if (!seen) return null;
  return (
    <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm text-warning">
      {fieldErrors[name] && <p className="mb-2">{fieldErrors[name]}</p>}
      <label className="flex items-center gap-2 text-ink">
        <input type="checkbox" name={name} className="h-4 w-4 accent-[var(--gold)]" />
        {label}
      </label>
    </div>
  );
}

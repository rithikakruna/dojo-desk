import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

const btn = {
  base: "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors min-h-10 px-4 disabled:opacity-50 disabled:pointer-events-none select-none",
  primary: "bg-gold text-on-gold shadow-sm hover:bg-gold-strong",
  secondary: "bg-surface text-ink border border-line-strong hover:border-gold hover:text-gold-strong",
  ghost: "text-muted hover:text-ink hover:bg-surface-2",
  danger: "bg-transparent text-danger border border-danger/40 hover:bg-danger/10",
};
export type BtnVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({ variant = "secondary", className, ...p }: ComponentProps<"button"> & { variant?: BtnVariant }) {
  return <button className={cx(btn.base, btn[variant], className)} {...p} />;
}
export function LinkButton({ variant = "secondary", className, ...p }: ComponentProps<typeof Link> & { variant?: BtnVariant }) {
  return <Link className={cx(btn.base, btn[variant], className)} {...p} />;
}

export function PageHeader({ title, description, actions, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6">
      {back && (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-xs text-faint hover:text-ink">
          ← {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-ink md:text-2xl">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="belt-rule" aria-hidden />
    </header>
  );
}

export function Card({ title, actions, children, className, pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx("shadow-card rounded-xl border border-line bg-surface", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {actions}
        </div>
      )}
      <div className={pad ? "p-4" : ""}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: ReactNode; href?: string }) {
  const inner = (
    <>
      <div className="text-xs text-faint">{label}</div>
      <div className="num mt-1.5 text-2xl font-semibold tracking-tight text-ink">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </>
  );
  const cls = "shadow-card block rounded-xl border border-line bg-surface p-4";
  return href ? (
    <Link href={href} className={cx(cls, "transition-colors hover:border-gold/50")}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

const tones = {
  neutral: "bg-surface-2 text-muted border-line-strong",
  gold: "bg-gold-soft text-gold-strong border-gold/30",
  success: "bg-success/10 text-success border-success/30",
  danger: "bg-danger/10 text-danger border-danger/30",
  warning: "bg-warning/10 text-warning border-warning/30",
  info: "bg-info/10 text-info border-info/30",
};
export type Tone = keyof typeof tones;
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx("inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone])}>{children}</span>;
}
export function statusTone(s: string): Tone {
  return (
    ({ Paid: "success", "Partially Paid": "warning", Unpaid: "info", Overdue: "danger", Opened: "info", Cancelled: "neutral", Active: "success", Inactive: "neutral", "On Hold": "warning", Present: "success", Absent: "danger", Late: "warning", Leave: "info", Saved: "success" } as Record<string, Tone>)[s] ?? "neutral"
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong px-6 py-12 text-center">
      <Enso className="mb-3 h-8 w-8 text-line-strong" />
      <p className="text-sm font-medium text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warning" | "danger" | "success"; children: ReactNode }) {
  const c = { info: "border-info/30 bg-info/5 text-info", warning: "border-warning/30 bg-warning/5 text-warning", danger: "border-danger/30 bg-danger/5 text-danger", success: "border-success/30 bg-success/5 text-success" }[tone];
  return <div className={cx("rounded-lg border px-3 py-2.5 text-sm", c)}>{children}</div>;
}

/** Shown where a feature waits for an owner or external decision: text only, never a working control (AT44). */
export function Blocked({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-xs text-muted">
      <Badge>Waiting · {id}</Badge>
      <span>{children}</span>
    </div>
  );
}

const field = "w-full rounded-lg border border-line-strong bg-surface px-3 min-h-10 text-sm text-ink placeholder:text-faint focus:border-gold focus:outline-none aria-[invalid=true]:border-danger";
// A field given its own width (w-32, w-48 …) drops the default full width, which would otherwise win in the CSS.
const fieldFor = (cls?: string) => (/(^|\s)w-/.test(cls ?? "") ? field.replace("w-full ", "") : field);
export function Input(p: ComponentProps<"input">) {
  return <input {...p} className={cx(fieldFor(p.className), p.className)} />;
}
export function Select(p: ComponentProps<"select">) {
  return <select {...p} className={cx(fieldFor(p.className), "pr-8", p.className)} />;
}
export function Textarea(p: ComponentProps<"textarea">) {
  return <textarea rows={3} {...p} className={cx(field, "py-2", p.className)} />;
}
export function Field({ label, hint, children, required, className }: { label: string; hint?: ReactNode; children: ReactNode; required?: boolean; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1.5 block text-xs font-medium text-muted">
        {label}
        {required && <span className="text-gold"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function Enso({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden fill="none">
      <path d="M33.5 13.2A15 15 0 1 0 35 20.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M33.6 13.4c.9 1.6 1.5 3.4 1.6 5.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity=".5" />
    </svg>
  );
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <Enso className="h-7 w-7 text-gold" />
      {!compact && (
        <span className="leading-none">
          <span className="block text-[13px] font-semibold tracking-[0.22em] text-ink">DOJO DESK</span>
        </span>
      )}
    </span>
  );
}

const BELT_COLORS: [RegExp, string][] = [
  [/white/i, "#e9e9ec"],
  [/yellow/i, "#e3c34a"],
  [/orange/i, "#e08a3c"],
  [/green/i, "#4fa36b"],
  [/blue/i, "#4f7fd6"],
  [/purple|violet/i, "#8a63c9"],
  [/brown/i, "#8a5a3c"],
  [/red/i, "#c9473f"],
  [/black/i, "#0b0b0b"],
];
export function BeltChip({ name }: { name: string | null | undefined }) {
  if (!name) return <span className="text-faint">—</span>;
  const c = BELT_COLORS.find(([r]) => r.test(name))?.[1] ?? "#6b6b73";
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
      <span className="h-2 w-4 rounded-sm border border-white/25" style={{ background: c }} aria-hidden />
      {name}
    </span>
  );
}

export function Tabs({ items, active }: { items: { href: string; label: string; key: string }[]; active: string }) {
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Sections">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cx("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm", t.key === active ? "border-gold text-ink" : "border-transparent text-muted hover:text-ink")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="skeleton mb-3 h-7 w-48" />
      <div className="skeleton mb-8 h-4 w-72" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-24" />
        ))}
      </div>
      <div className="skeleton mt-6 h-64" />
    </div>
  );
}

export function DL({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-faint">{k}</dt>
          <dd className="mt-0.5 break-words text-sm text-ink">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

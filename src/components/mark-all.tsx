"use client";
/** Sets every student's mark in the surrounding form at once. */
export function MarkAll({ value, label }: { value: string; label: string }) {
  return (
    <button
      type="button"
      className="min-h-9 rounded-lg border border-line-strong px-3 text-xs text-muted hover:text-ink"
      onClick={(e) => e.currentTarget.form?.querySelectorAll<HTMLInputElement>(`input[type=radio][value="${value}"]`).forEach((r) => (r.checked = true))}
    >
      {label}
    </button>
  );
}

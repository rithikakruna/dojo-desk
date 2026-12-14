// Fixed settings (C9): currency INR, business timezone Asia/Kolkata. Money is whole paise.
export const TZ = "Asia/Kolkata";

export function rupees(paise: number | null | undefined): string {
  const v = Number(paise ?? 0) / 100;
  return "₹" + v.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
}

/** Parses "1,000" or "1000.50" into paise; returns null when not a valid amount. */
export function toPaise(input: unknown): number | null {
  const s = String(input ?? "").replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [r, p = ""] = s.split(".");
  return Number(r) * 100 + Number(p.padEnd(2, "0"));
}

export function istToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

export function fmtDate(d: string | Date | null | undefined, lang: "en" | "ta" = "en"): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d.length === 10 ? d + "T00:00:00+05:30" : d) : d;
  return new Intl.DateTimeFormat(lang === "ta" ? "ta-IN" : "en-IN", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric" }).format(date);
}
export function fmtDateTime(d: string | Date | null | undefined): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(d));
}
export function fmtMonth(d: string | null | undefined, lang: "en" | "ta" = "en"): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat(lang === "ta" ? "ta-IN" : "en-IN", { timeZone: TZ, month: "long", year: "numeric" }).format(new Date(d.slice(0, 10) + "T00:00:00+05:30"));
}

/** Due date for a due day in a month; a shorter month uses its last day (4.2). month = "YYYY-MM". */
export function dueDateFor(month: string, dueDay: number): string {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(dueDay, last)).padStart(2, "0")}`;
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function maskMobile(m: string) {
  return m.replace(/^(\+91)(\d{2})\d{4}(\d{4})$/, "$1 $2xxxx$3");
}

/** Normalises an Indian mobile to +91XXXXXXXXXX, or null. */
export function normMobile(input: unknown): string | null {
  let s = String(input ?? "").replace(/[\s\-()]/g, "");
  if (s.startsWith("+91")) s = s.slice(3);
  else if (s.startsWith("91") && s.length === 12) s = s.slice(2);
  else if (s.startsWith("0") && s.length === 11) s = s.slice(1);
  return /^[6-9]\d{9}$/.test(s) ? "+91" + s : null;
}

/** Attendance % = (present + late) out of present + late + absent. Leave is not counted. "—" when nothing counts. */
export function attendancePct(c: { present: number; late: number; absent: number }): string {
  const n = c.present + c.late + c.absent;
  return n ? `${Math.round(((c.present + c.late) / n) * 100)}%` : "—";
}

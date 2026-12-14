import { addDays, istToday } from "../format";
import type { Filters } from "./reports";

const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** Same filters for the report screen and its exports, so both show the same records. */
export function filtersFrom(get: (k: string) => unknown): Filters {
  const today = istToday();
  return { from: date(get("from")) ?? addDays(today, -30), to: date(get("to")) ?? today, student: uuid(get("student")), category: uuid(get("category")) };
}

import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { AppError, toAppError } from "./errors";

export type ActionResult =
  | { ok: true; message?: string; redirect?: string; link?: { href: string; label: string } }
  | { ok: false; error: string; code?: string; fieldErrors?: Record<string, string> };

/** Runs a mutation and turns failures into plain messages with a stable code. */
export async function act(fn: () => Promise<Omit<Extract<ActionResult, { ok: true }>, "ok"> | void>): Promise<ActionResult> {
  try {
    const r = (await fn()) ?? {};
    revalidatePath("/", "layout");
    return { ok: true, ...r };
  } catch (e) {
    unstable_rethrow(e); // let Next.js redirects and not-found pass through
    const err = toAppError(e);
    return { ok: false, error: err.message, code: err.code, fieldErrors: err.field ? { [err.field]: err.message } : undefined };
  }
}

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export const opt = (fd: FormData, k: string) => str(fd, k) || null;
export function req(fd: FormData, k: string, label: string) {
  const v = str(fd, k);
  if (!v) throw new AppError("REQUIRED", `${label} is required.`, k);
  return v;
}
export function dateField(fd: FormData, k: string, label: string, required = true) {
  const v = str(fd, k);
  if (!v) {
    if (required) throw new AppError("REQUIRED", `${label} is required.`, k);
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) throw new AppError("BAD_DATE", `${label} is not a valid date.`, k);
  return v;
}

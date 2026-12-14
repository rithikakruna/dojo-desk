import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { getDb } from "./db";
import { sessionFromToken } from "./services/auth";

export const COOKIE = "dd_s";

export type Master = { id: string; name: string; academyId: string; sessionId: string; mustChangePassword: boolean };

export async function setSessionCookie(token: string, maxAge: number) {
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge });
}

export async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "local";
}

export async function currentMaster(): Promise<Master | null> {
  await io(); // everything after this renders per request (times, balances)
  const s = await sessionFromToken((await cookies()).get(COOKIE)?.value);
  if (!s || s.role !== "master") return null;
  const db = await getDb();
  const { rows } = await db.query<{ id: string; name: string; academy_id: string }>("select id, name, academy_id from master_profiles where auth_user_id = $1", [s.user_id]);
  return rows[0] ? { id: rows[0].id, name: rows[0].name, academyId: rows[0].academy_id, sessionId: s.id, mustChangePassword: s.must_change_password } : null;
}

/**
 * Every admin screen and operation calls this first. A cookie whose session has ended (expired, signed out
 * elsewhere) sends the browser to the sign-in page with a note. A password that must be changed blocks
 * everything except the security page.
 */
export async function requireMaster(opts?: { passwordChangePage?: boolean }): Promise<Master> {
  const m = await currentMaster();
  if (!m) redirect((await cookies()).has(COOKIE) ? "/login?expired=1" : "/login");
  if (m.mustChangePassword && !opts?.passwordChangePage) redirect("/settings/security?change=1");
  return m;
}

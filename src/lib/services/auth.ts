// Sign-in for the academy administrator: email + password only. There is no other login.
// Identity and role always come from the server-side session, never from a request body.
import { getDb, type Q } from "../db";
import { AppError } from "../errors";
import { hashPassword, randomToken, sha256, verifyPassword } from "../crypto";
import { sendMail } from "../mail";

export type Role = "master" | "parent";
const MASTER_TTL_H = 12;
export const MIN_PASSWORD = 12;

/** Sliding-window rate limit. Returns false when the limit is reached. */
export async function rateHit(q: Q, bucket: string, limit: number, windowSec: number): Promise<boolean> {
  const { rows } = await q.query<{ n: number }>(
    "select count(*)::int n from app_auth.rate_events where bucket = $1 and created_at > now() - make_interval(secs => $2)",
    [bucket, windowSec],
  );
  if (rows[0].n >= limit) return false;
  await q.query("insert into app_auth.rate_events(bucket) values ($1)", [bucket]);
  return true;
}

async function createSession(q: Q, userId: string) {
  const token = randomToken();
  await q.query(
    "insert into app_auth.sessions(token_hash, user_id, role, expires_at) values ($1, $2, 'master', now() + make_interval(hours => $3))",
    [sha256(token), userId, MASTER_TTL_H],
  );
  return { token, maxAge: MASTER_TTL_H * 3600 };
}

export async function sessionFromToken(token: string | undefined) {
  if (!token) return null;
  const db = await getDb();
  const { rows } = await db.query<{ user_id: string; role: Role; id: string; must_change_password: boolean }>(
    `select s.id, s.user_id, s.role, u.must_change_password from app_auth.sessions s join app_auth.users u on u.id = s.user_id
     where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()`,
    [sha256(token)],
  );
  return rows[0] ?? null;
}

export async function revokeToken(token: string | undefined) {
  if (!token) return;
  const db = await getDb();
  await db.query("update app_auth.sessions set revoked_at = now() where token_hash = $1 and revoked_at is null", [sha256(token)]);
}

export function checkNewPassword(pw: string, confirm: string, field = "new_password") {
  if (pw.length < MIN_PASSWORD) throw new AppError("WEAK_PASSWORD", `Use at least ${MIN_PASSWORD} characters.`, field);
  if (pw !== confirm) throw new AppError("PASSWORD_MISMATCH", "The two passwords are not the same.", "confirm_password");
}

type AdminRow = { id: string; password_hash: string; locked: boolean };
const ADMIN_SQL =
  "select u.id, u.password_hash, coalesce(u.locked_until > now(), false) locked from app_auth.users u join master_profiles m on m.auth_user_id = u.id";

async function failed(q: Q, id: string) {
  await q.query(
    "update app_auth.users set failed_count = failed_count + 1, locked_until = case when failed_count + 1 >= 5 then now() + interval '15 minutes' else locked_until end where id = $1",
    [id],
  );
}

const BAD_SIGN_IN = "The email or password is not correct.";
const RATE_LIMITED = () => new AppError("RATE_LIMITED", "Too many attempts. Please wait 15 minutes and try again.");

export async function signInMaster(emailRaw: string, password: string, ip: string) {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !password) throw new AppError("REQUIRED", "Enter your email and password.");
  const db = await getDb();
  if (!(await rateHit(db, `master-ip:${ip}`, 20, 900))) throw RATE_LIMITED();
  const u = (await db.query<AdminRow>(`${ADMIN_SQL} where u.email = $1`, [email])).rows[0];
  if (u?.locked) throw new AppError("LOCKED", "This account is locked for 15 minutes after repeated failed attempts.");
  const ok = verifyPassword(password, u?.password_hash ?? null); // runs even for an unknown email, so timing does not reveal it
  if (!u || !ok) {
    if (u) await failed(db, u.id);
    throw new AppError("BAD_CREDENTIALS", BAD_SIGN_IN);
  }
  return db.tx(async (q) => {
    await q.query("update app_auth.users set failed_count = 0, locked_until = null where id = $1", [u.id]);
    return createSession(q, u.id);
  });
}

const RESET_MINUTES = 30;
const APP_URL = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

/** Forgot password, step 1: emails a one-time link to the admin. Gives the same answer whether or not the email matches. */
export async function requestPasswordReset(emailRaw: string, ip: string) {
  const db = await getDb();
  if (!(await rateHit(db, `reset-mail:${ip}`, 5, 900))) throw RATE_LIMITED();
  const u = (await db.query<{ id: string; email: string }>(
    "select u.id, u.email from app_auth.users u join master_profiles m on m.auth_user_id = u.id where u.email = $1",
    [emailRaw.trim().toLowerCase()],
  )).rows[0];
  if (!u) return;
  const token = randomToken(); // only its hash is stored; a newer link replaces an older one
  await db.query("update app_auth.users set reset_token_hash = $2, reset_expires_at = now() + make_interval(mins => $3) where id = $1", [
    u.id,
    sha256(token),
    RESET_MINUTES,
  ]);
  await sendMail(
    u.email,
    "Reset your DOJO DESK password",
    `Open this link to choose a new password:\n\n${APP_URL()}/login/reset?token=${token}\n\nIt works once, for ${RESET_MINUTES} minutes. If you did not ask for this, ignore this email; your password stays the same.`,
  );
}

/** Forgot password, step 2: the emailed link sets a new password once and signs out every session. */
export async function resetPasswordWithToken(token: string, pw: string, confirm: string, ip: string) {
  checkNewPassword(pw, confirm);
  const db = await getDb();
  if (!(await rateHit(db, `reset-ip:${ip}`, 10, 900))) throw RATE_LIMITED();
  const u = token
    ? (await db.query<{ id: string }>("select id from app_auth.users where reset_token_hash = $1 and reset_expires_at > now()", [sha256(token)])).rows[0]
    : undefined;
  if (!u) throw new AppError("BAD_RESET_LINK", "This reset link has expired or was already used. Ask for a new one.");
  await db.tx(async (q) => {
    await q.query(
      `update app_auth.users set password_hash = $2, must_change_password = false, failed_count = 0, locked_until = null,
              reset_token_hash = null, reset_expires_at = null where id = $1`,
      [u.id, hashPassword(pw)],
    );
    await q.query("update app_auth.sessions set revoked_at = now() where user_id = $1 and revoked_at is null", [u.id]);
    await q.query("insert into audit_logs(action, table_name, after) values ('auth.reset_password', 'app_auth.users', '{}')");
  });
}

async function adminOf(q: Q, masterId: string) {
  const u = (await q.query<AdminRow & { email: string }>(`${ADMIN_SQL.replace("select u.id", "select u.id, u.email")} where m.id = $1`, [masterId])).rows[0];
  if (!u) throw new AppError("NOT_FOUND", "Administrator not found.");
  return u;
}

function needPassword(u: AdminRow, pw: string, field = "current_password") {
  if (!verifyPassword(pw, u.password_hash)) throw new AppError("BAD_PASSWORD", "Your current password is not correct.", field);
}

export async function changePassword(masterId: string, sessionId: string, current: string, pw: string, confirm: string) {
  const db = await getDb();
  const u = await adminOf(db, masterId);
  needPassword(u, current);
  checkNewPassword(pw, confirm);
  if (pw === current) throw new AppError("SAME_PASSWORD", "Choose a password different from the current one.", "new_password");
  await db.tx(async (q) => {
    await q.query("update app_auth.users set password_hash = $2, must_change_password = false where id = $1", [u.id, hashPassword(pw)]);
    // other devices are signed out; this one stays signed in
    await q.query("update app_auth.sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null", [u.id, sessionId]);
    await q.query("insert into audit_logs(actor_id, action, table_name, after) values ($1, 'auth.change_password', 'app_auth.users', '{}')", [masterId]);
  });
}

export async function updateProfile(masterId: string, name: string, emailRaw: string, current: string) {
  const email = emailRaw.trim().toLowerCase();
  if (!name.trim()) throw new AppError("REQUIRED", "Name is required.", "name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError("BAD_EMAIL", "Enter a valid email address.", "email");
  const db = await getDb();
  const u = await adminOf(db, masterId);
  if (email !== u.email) needPassword(u, current); // changing the sign-in email needs the password
  await db.tx(async (q) => {
    await q.query("update app_auth.users set email = $2 where id = $1", [u.id, email]);
    await q.query("update master_profiles set name = $2 where id = $1", [masterId, name.trim()]);
    await q.query("insert into audit_logs(actor_id, action, table_name, after) values ($1, 'auth.profile', 'master_profiles', $2)", [
      masterId,
      JSON.stringify({ name: name.trim(), email_changed: email !== u.email }),
    ]);
  });
}

export async function securityState(masterId: string) {
  const db = await getDb();
  const u = await adminOf(db, masterId);
  const r = (await db.query<{ must: boolean; open: number }>(
    "select must_change_password must, (select count(*)::int from app_auth.sessions where user_id = $1 and revoked_at is null and expires_at > now()) open from app_auth.users where id = $1",
    [u.id],
  )).rows[0];
  return { email: u.email, mustChange: r.must, openSessions: r.open };
}

export async function signOutOtherSessions(masterId: string, sessionId: string) {
  const db = await getDb();
  const u = await adminOf(db, masterId);
  await db.query("update app_auth.sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null", [u.id, sessionId]);
}

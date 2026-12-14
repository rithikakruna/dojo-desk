import { describe, it, expect, beforeEach, vi } from "vitest";
import { freshDb } from "./helpers";
import * as A from "@/lib/services/auth";
import { hashPassword } from "@/lib/crypto";
import type { DB } from "@/lib/db";
import fs from "node:fs";

let ctx: Awaited<ReturnType<typeof freshDb>>;
let db: DB;
const EMAIL = "m@test.local";
const PW = "correct-horse-battery";
let ip = 0;
const nextIp = () => `10.0.0.${++ip}`; // each attempt from its own address, so the per-address limit does not interfere
const sessionId = async () => (await db.query<{ id: string }>("select id from app_auth.sessions order by created_at desc limit 1")).rows[0].id;

beforeEach(async () => {
  ctx = await freshDb();
  db = ctx.db;
  await db.query("update app_auth.users set password_hash=$1", [hashPassword(PW)]);
});

/** Asks for a reset link and returns the token from the message (printed, as no SMTP_URL is set in tests). */
async function resetToken(email = EMAIL) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await A.requestPasswordReset(email, nextIp());
  const text = log.mock.calls.flat().join("\n");
  log.mockRestore();
  return text.match(/token=([\w-]+)/)?.[1];
}

describe("sign-in", () => {
  it("email and password sign in; wrong password, unknown email and empty fields are refused", async () => {
    const s = await A.signInMaster(EMAIL, PW, nextIp());
    expect(s.token).toBeTruthy();
    expect(await A.sessionFromToken(s.token)).toMatchObject({ role: "master" });
    await expect(A.signInMaster(EMAIL, "wrong-password-123", nextIp())).rejects.toMatchObject({ code: "BAD_CREDENTIALS" });
    await expect(A.signInMaster("other@test.local", PW, nextIp())).rejects.toMatchObject({ code: "BAD_CREDENTIALS" });
    await expect(A.signInMaster("", "", nextIp())).rejects.toMatchObject({ code: "REQUIRED" });
  });

  it("an account that had an authenticator before signs in with email and password only", async () => {
    await db.query("update app_auth.users set totp_secret_enc = 'old', recovery_codes = '{x}'");
    await db.exec(fs.readFileSync("db/migrations/004_password_only_signin.sql", "utf8").split("\n").find((l: string) => l.startsWith("update"))!);
    await A.signInMaster(EMAIL, PW, nextIp());
  });

  it("logout ends the session", async () => {
    const s = await A.signInMaster(EMAIL, PW, nextIp());
    await A.revokeToken(s.token);
    expect(await A.sessionFromToken(s.token)).toBeNull();
  });

  it("locks the account after 5 wrong passwords", async () => {
    for (let i = 0; i < 5; i++) await expect(A.signInMaster(EMAIL, "wrong-password-123", nextIp())).rejects.toBeTruthy();
    await expect(A.signInMaster(EMAIL, PW, nextIp())).rejects.toMatchObject({ code: "LOCKED" });
  });
});

describe("password reset and change", () => {
  it("forgot password: the emailed link sets a new password once and signs out every session", async () => {
    const old = await A.signInMaster(EMAIL, PW, nextIp());
    expect(await resetToken("nobody@test.local")).toBeUndefined(); // no link for an unknown email, and no error either
    const token = (await resetToken())!;
    expect(token).toBeTruthy();
    await expect(A.resetPasswordWithToken("made-up-token", "brand-new-password", "brand-new-password", nextIp())).rejects.toMatchObject({ code: "BAD_RESET_LINK" });
    await expect(A.resetPasswordWithToken(token, "short", "short", nextIp())).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await A.resetPasswordWithToken(token, "brand-new-password", "brand-new-password", nextIp());
    expect(await A.sessionFromToken(old.token)).toBeNull();
    await A.signInMaster(EMAIL, "brand-new-password", nextIp());
    await expect(A.resetPasswordWithToken(token, "another-password-1", "another-password-1", nextIp())).rejects.toMatchObject({ code: "BAD_RESET_LINK" });
  });

  it("an expired reset link is refused", async () => {
    const token = (await resetToken())!;
    await db.query("update app_auth.users set reset_expires_at = now() - interval '1 minute'");
    await expect(A.resetPasswordWithToken(token, "brand-new-password", "brand-new-password", nextIp())).rejects.toMatchObject({ code: "BAD_RESET_LINK" });
  });

  it("change password needs the current one, keeps this session, signs out others and clears a forced change", async () => {
    await db.query("update app_auth.users set must_change_password = true");
    const other = await A.signInMaster(EMAIL, PW, nextIp());
    const mine = await A.signInMaster(EMAIL, PW, nextIp());
    expect((await A.sessionFromToken(mine.token))?.must_change_password).toBe(true);
    await expect(A.changePassword(ctx.master, await sessionId(), "wrong", "next-password-123", "next-password-123")).rejects.toMatchObject({ code: "BAD_PASSWORD" });
    await expect(A.changePassword(ctx.master, await sessionId(), PW, "next-password-123", "different-12345")).rejects.toMatchObject({ code: "PASSWORD_MISMATCH" });
    await A.changePassword(ctx.master, await sessionId(), PW, "next-password-123", "next-password-123");
    expect(await A.sessionFromToken(other.token)).toBeNull();
    expect((await A.sessionFromToken(mine.token))?.must_change_password).toBe(false);
    await A.signInMaster(EMAIL, "next-password-123", nextIp());
  });

  it("changing the sign-in email needs the password", async () => {
    await expect(A.updateProfile(ctx.master, "Sensei", "new@test.local", "")).rejects.toMatchObject({ code: "BAD_PASSWORD" });
    await A.updateProfile(ctx.master, "Sensei", "new@test.local", PW);
    await A.signInMaster("new@test.local", PW, nextIp());
  });
});

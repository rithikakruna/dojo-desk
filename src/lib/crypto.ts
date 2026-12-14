// Password hashing, tokens and signed links, all from node:crypto.
import crypto from "node:crypto";

export function secret(): Buffer {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET is missing or shorter than 32 characters. Run: npm run setup");
  return crypto.createHash("sha256").update(s).digest();
}

export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}
export function verifyPassword(pw: string, stored: string | null): boolean {
  if (!stored) {
    crypto.scryptSync(pw, "timing-pad", 64); // same cost either way
    return false;
  }
  const [, salt, key] = stored.split("$");
  const got = crypto.scryptSync(pw, Buffer.from(salt, "base64"), 64, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(got, Buffer.from(key, "base64"));
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const hmac = (s: string) => crypto.createHmac("sha256", secret()).update(s).digest("base64url");
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

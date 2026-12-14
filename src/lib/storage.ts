// Private file storage (8.3). Files live outside the public folder and are served only through
// short-lived signed links issued after an authorisation check (O23).
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { AppError } from "./errors";
import { hmac, safeEqual } from "./crypto";

const ROOT = () => process.env.STORAGE_DIR || path.join(process.cwd(), ".data", "storage");
// shortcut: Vercel has no lasting disk, so uploads are refused there; add blob storage (e.g. Vercel Blob) to allow them online.
export const fileStorage = !process.env.VERCEL;
export type Bucket = "photos" | "certificates" | "receipts" | "logo";

const TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  "image/webp": { ext: "webp", magic: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  "application/pdf": { ext: "pdf", magic: (b) => b.subarray(0, 5).toString() === "%PDF-" },
};

/** Checks type by content (not by name) and size, then stores the file. Returns the stored path. */
export async function saveUpload(bucket: Bucket, file: File | null, allowed: string[], maxBytes: number): Promise<string | null> {
  if (!file || file.size === 0) return null;
  if (file.size > maxBytes) throw new AppError("FILE_TOO_BIG", `The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  const buf = Buffer.from(await file.arrayBuffer());
  const type = allowed.find((t) => TYPES[t]?.magic(buf));
  if (!type) throw new AppError("FILE_TYPE", `This file type is not allowed. Use ${allowed.map((t) => TYPES[t].ext.toUpperCase()).join(", ")}.`);
  return saveBytes(bucket, buf, TYPES[type].ext);
}

export async function saveBytes(bucket: Bucket, buf: Buffer, ext: string): Promise<string> {
  if (!fileStorage) throw new AppError("NO_FILE_STORAGE", "File uploads are not available in the online version yet. Use the app on the academy computer to upload files.");
  const rel = `${bucket}/${crypto.randomUUID()}.${ext}`;
  await fs.mkdir(path.join(/*turbopackIgnore: true*/ ROOT(), bucket), { recursive: true });
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ ROOT(), rel), buf, { flag: "wx" });
  return rel;
}

export async function readFile(rel: string): Promise<Buffer> {
  if (!/^(photos|certificates|receipts|logo)\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(rel)) throw new AppError("NOT_FOUND", "File not found.");
  return fs.readFile(path.join(/*turbopackIgnore: true*/ ROOT(), rel));
}

/** Signed link valid for `ttlSec` seconds. Call only after checking the caller may see the file. */
export function signedUrl(rel: string, ttlSec = 300) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const p = Buffer.from(rel).toString("base64url");
  return `/api/files/${p}.${exp}.${hmac(`${rel}.${exp}`)}`;
}
export function verifySigned(token: string): string | null {
  const [p, exp, sig] = token.split(".");
  if (!p || !exp || !sig || Number(exp) < Date.now() / 1000) return null;
  const rel = Buffer.from(p, "base64url").toString();
  return safeEqual(sig, hmac(`${rel}.${exp}`)) ? rel : null;
}

export const contentType = (rel: string) => ({ jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" })[rel.split(".").pop()!] ?? "application/octet-stream";

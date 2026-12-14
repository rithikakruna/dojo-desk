// Local backup and restore test (section 9, G3 interim). Run with the app STOPPED: the embedded database
// must not be open in two programs at once.
//   npm run backup              -> backups/<time>/database.tar.gz + files/
//   npm run backup -- --verify  -> also restores the copy into memory and compares row counts
// A hosted PostgreSQL (DATABASE_URL) is backed up by the host or with pg_dump; see docs/BACKUP-AND-RESTORE.md.
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const ROOT = process.cwd();
const DATA = path.join(ROOT, ".data", "pglite");
const FILES = path.join(ROOT, ".data", "storage");
const TABLES = ["students", "families", "guardians", "invoices", "invoice_items", "payments", "payment_allocations", "payment_reversals", "receipts", "attendance_records", "grading_records", "audit_logs"];

async function counts(db: PGlite) {
  const out: Record<string, number> = {};
  for (const t of TABLES) out[t] = Number((await db.query<{ n: number }>(`select count(*)::int n from ${t}`)).rows[0].n);
  return out;
}

async function main() {
  if (process.env.DATABASE_URL) {
    console.error("DATABASE_URL is set: back up the hosted database with your host's backups or pg_dump (docs/BACKUP-AND-RESTORE.md).");
    process.exit(1);
  }
  if (!fs.existsSync(DATA)) throw new Error("No local database found at .data/pglite. Run npm run setup first.");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = path.join(ROOT, "backups", stamp);
  fs.mkdirSync(dir, { recursive: true });

  const db = new PGlite({ dataDir: DATA });
  await db.waitReady;
  const before = await counts(db);
  const dump = await db.dumpDataDir("gzip");
  await db.close();
  const file = path.join(dir, "database.tar.gz");
  fs.writeFileSync(file, Buffer.from(await dump.arrayBuffer()));
  if (fs.existsSync(FILES)) fs.cpSync(FILES, path.join(dir, "files"), { recursive: true });
  fs.writeFileSync(path.join(dir, "counts.json"), JSON.stringify(before, null, 2));
  console.log(`Backup written to ${path.relative(ROOT, dir)} (${(fs.statSync(file).size / 1024).toFixed(0)} KB database)`);

  if (process.argv.includes("--verify")) {
    const restored = new PGlite({ loadDataDir: new Blob([fs.readFileSync(file)]) });
    await restored.waitReady;
    const after = await counts(restored);
    await restored.close();
    const diff = TABLES.filter((t) => before[t] !== after[t]);
    if (diff.length) {
      console.error("Restore test FAILED. Different row counts:", diff.map((t) => `${t} ${before[t]}→${after[t]}`).join(", "));
      process.exit(1);
    }
    console.log("Restore test passed: every checked table has the same number of rows.", after);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

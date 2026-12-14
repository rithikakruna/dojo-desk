// Database access. Locally this runs a real PostgreSQL engine embedded in Node (PGlite), stored in .data/pglite.
// Set DATABASE_URL to use a hosted PostgreSQL (for example Supabase) instead; the same migrations run there.
import fs from "node:fs";
import path from "node:path";

export type Row = Record<string, unknown>;
export interface Q {
  query<T = Row>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
}
export interface DB extends Q {
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const INT8 = 20, NUMERIC = 1700, DATE = 1082, INT4 = 23;

async function openPglite(dir?: string): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const pg = new PGlite({
    dataDir: dir,
    parsers: { [INT8]: Number, [NUMERIC]: Number, [INT4]: Number, [DATE]: (v: string) => v },
  });
  await pg.waitReady;
  return {
    query: (sql, params) => pg.query(sql, params) as never,
    exec: (sql) => pg.exec(sql),
    // PGlite runs one transaction at a time, so concurrent requests are serialised.
    tx: (fn) => pg.transaction((t) => fn({ query: (s, p) => t.query(s, p) as never, exec: (s) => t.exec(s) })),
    close: () => pg.close(),
  };
}

async function openPg(url: string): Promise<DB> {
  const pgmod = await import("pg");
  const { Pool, types } = pgmod.default;
  types.setTypeParser(INT8, Number);
  types.setTypeParser(NUMERIC, Number);
  types.setTypeParser(DATE, (v: string) => v);
  const pool = new Pool({ connectionString: url, max: 5 });
  return {
    query: (sql, params) => pool.query(sql, params as unknown[]) as never,
    exec: (sql) => pool.query(sql),
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const out = await fn({ query: (s, p) => c.query(s, p as unknown[]) as never, exec: (s) => c.query(s) });
        await c.query("commit");
        return out;
      } catch (e) {
        await c.query("rollback").catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    close: () => pool.end(),
  };
}

export async function migrate(db: DB) {
  await db.query(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
  const dir = path.join(process.cwd(), "db", "migrations");
  const done = new Set((await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name));
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), "utf8");
    await db.tx(async (q) => {
      await q.exec(sql);
      await q.query("insert into schema_migrations(name) values ($1)", [f]);
    });
  }
}

export async function openDb(opts: { url?: string; dir?: string; memory?: boolean } = {}): Promise<DB> {
  const db = opts.url ? await openPg(opts.url) : await openPglite(opts.memory ? undefined : opts.dir);
  await migrate(db);
  return db;
}

const g = globalThis as unknown as { __ddDb?: Promise<DB>; __ddMigN?: number; __ddMig?: Promise<unknown> };
let testDb: DB | null = null;
export function setTestDb(db: DB | null) {
  testDb = db;
}

export function getDb(): Promise<DB> {
  if (testDb) return Promise.resolve(testDb);
  g.__ddDb ??= openDb({
    url: process.env.DATABASE_URL || undefined,
    dir: process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pglite"),
  });
  // A running server picks up migration files added after it started.
  const n = fs.readdirSync(path.join(process.cwd(), "db", "migrations")).length;
  if (g.__ddMigN !== n) {
    g.__ddMigN = n;
    g.__ddMig = g.__ddDb.then(migrate);
  }
  return g.__ddMig!.then(() => g.__ddDb!);
}

import { openDb, setTestDb, type DB } from "@/lib/db";
import { createStudent } from "@/lib/services/students";

process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";

export async function freshDb() {
  const db = await openDb({ memory: true });
  setTestDb(db);
  const a = (await db.query<{ id: string }>("insert into academies(display_name) values ('Test Dojo') returning id")).rows[0];
  await db.query("insert into academy_settings(academy_id) values ($1)", [a.id]);
  const u = (await db.query<{ id: string }>("insert into app_auth.users(email) values ('m@test.local') returning id")).rows[0];
  const m = (await db.query<{ id: string }>("insert into master_profiles(auth_user_id, academy_id, name) values ($1,$2,'Master') returning id", [u.id, a.id])).rows[0];
  const belt = (await db.query<{ id: string }>("insert into belt_levels(name, sort_order) values ('White', 10) returning id")).rows[0].id;
  return { db, master: m.id, belt };
}

let seq = 0;
export async function addStudent(
  ctx: { master: string; belt: string },
  o: { name?: string; fee?: number | null; dueDay?: number; mobile?: string | null; joined?: string } = {},
) {
  seq++;
  const id = await createStudent(ctx.master, {
    name: o.name ?? `Student ${seq}`,
    current_belt_id: ctx.belt,
    monthly_fee: o.fee === undefined ? 100000 : o.fee,
    due_day: o.dueDay ?? 10,
    contact_mobile: o.mobile === undefined ? `98${String(10000000 + seq).slice(-8)}` : o.mobile,
    parent_name: `Parent ${seq}`,
  });
  // Tests bill past months too, so move the join date back (the app uses today's date).
  const { getDb } = await import("@/lib/db");
  await (await getDb()).query("update students set admission_date=$2 where id=$1", [id, o.joined ?? "2025-01-01"]);
  return id;
}

export async function invoiceOf(db: DB, studentId: string, month?: string) {
  return (await db.query<{ id: string; total: number; paid: number; balance: number; status: string; due_date: string }>(
    `select i.id, i.total::int, i.paid::int, i.balance::int, i.status, i.due_date::text from invoice_summaries i
     where exists (select 1 from invoice_items ii where ii.invoice_id=i.id and ii.student_id=$1) and i.status <> 'Cancelled'
       and ($2::text is null or to_char(i.billing_month,'YYYY-MM') = $2) order by i.created_at desc limit 1`,
    [studentId, month ?? null],
  )).rows[0];
}

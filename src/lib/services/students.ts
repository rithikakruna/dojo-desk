// Students. Each student has their own fee account (an internal "family" row with one member),
// so invoices, payments and receipts are always for one student.
import { getDb, type Q } from "../db";
import { audit } from "../audit";
import { AppError } from "../errors";
import { istToday, normMobile } from "../format";

export type StudentInput = {
  name: string;
  current_belt_id: string;
} & Partial<FeeContact>;

/** Batches were removed: every student is in this one hidden group, which attendance sessions are recorded against. */
export async function allStudentsGroup(q: Q) {
  return (await q.query<{ id: string }>(
    "insert into batches(name) values ('All students') on conflict (name) do update set active = true returning id",
  )).rows[0].id;
}

/** Kept on the student's page, not the add form. Leaving a field out of an update keeps its value. */
export type FeeContact = {
  monthly_fee: number | null; // paise; null = use the academy default fee
  due_day: number;
  contact_mobile: string | null;
  parent_name: string | null;
};

async function tuitionCategory(q: Q) {
  return (await q.query<{ id: string }>("select id from fee_categories where type = 'Monthly Tuition' order by created_at limit 1")).rows[0].id;
}

async function nextFamilyCode(q: Q) {
  const { rows } = await q.query<{ n: number }>("select coalesce(max(substring(family_code from '^FAM-(\\d+)$')::int), 0) + 1 n from families");
  return `FAM-${String(rows[0].n).padStart(4, "0")}`;
}

async function nextStudentNo(q: Q) {
  const { rows } = await q.query<{ n: number }>("select coalesce(max(substring(admission_no from '(\\d+)$')::int), 0) + 1 n from students");
  return `A${String(rows[0].n).padStart(4, "0")}`;
}

function validate(i: StudentInput) {
  if (!i.name.trim()) throw new AppError("REQUIRED", "Student name is required.", "name");
  if (!i.current_belt_id) throw new AppError("REQUIRED", "Choose a belt.", "current_belt_id");
  validateFeeContact(i);
}

function validateFeeContact(i: Partial<FeeContact>) {
  if (i.due_day !== undefined && (!Number.isInteger(i.due_day) || i.due_day < 1 || i.due_day > 31)) throw new AppError("DUE_DAY", "Due day must be from 1 to 31.", "due_day");
  if (i.contact_mobile && !normMobile(i.contact_mobile)) throw new AppError("MOBILE_INVALID", "Enter a valid 10-digit Indian mobile number.", "contact_mobile");
}

async function checkBelt(q: Q, beltId: string) {
  if (!(await q.query("select 1 from belt_levels where id=$1", [beltId])).rows.length) throw new AppError("BELT", "That belt does not exist.", "current_belt_id");
}

export async function linkGuardian(q: Q, actor: string | null, studentId: string, name: string, mobileRaw: string, relationship?: string | null) {
  const mobile = normMobile(mobileRaw);
  if (!mobile) throw new AppError("MOBILE_INVALID", "Enter a valid 10-digit Indian mobile number.", "contact_mobile");
  let g = (await q.query<{ id: string }>("select id from guardians where mobile = $1", [mobile])).rows[0];
  if (!g) {
    g = (await q.query<{ id: string }>("insert into guardians(name, mobile) values ($1, $2) returning id", [name.trim(), mobile])).rows[0];
    await audit(q, actor, "guardian.create", "guardians", g.id, undefined, { name: name.trim() });
  } else {
    await q.query("update guardians set name=$2 where id=$1", [g.id, name.trim()]);
  }
  await q.query(
    `insert into guardian_student_links(guardian_id, student_id, relationship, portal_access) values ($1, $2, $3, false)
     on conflict (guardian_id, student_id) where revoked_at is null do nothing`,
    [g.id, studentId, relationship ?? null],
  );
  return g.id;
}

/** The contact used for WhatsApp reminders: replaces any earlier contact for this student. */
async function setContact(q: Q, actor: string, studentId: string, studentName: string, mobile: string | null, parentName: string | null) {
  const cur = (await q.query<{ mobile: string; name: string }>(
    "select g.mobile, g.name from guardian_student_links l join guardians g on g.id=l.guardian_id where l.student_id=$1 and l.revoked_at is null order by l.created_at limit 1",
    [studentId],
  )).rows[0];
  const want = mobile ? normMobile(mobile) : null;
  const name = parentName?.trim() || `Parent of ${studentName.trim()}`;
  if (cur?.mobile === want && (!want || cur?.name === name)) return;
  await q.query("update guardian_student_links set revoked_at=now() where student_id=$1 and revoked_at is null", [studentId]);
  if (want) await linkGuardian(q, actor, studentId, name, want);
}

export async function createStudent(actor: string, i: StudentInput) {
  validate(i);
  const db = await getDb();
  return db.tx(async (q) => {
    await checkBelt(q, i.current_belt_id);
    const today = istToday();
    const dueDay = i.due_day ?? (await q.query<{ d: number }>("select default_due_day d from academy_settings limit 1")).rows[0]?.d ?? 1;
    const s = (await q.query<{ id: string }>(
      "insert into students(admission_no, name, admission_date, due_day, current_belt_id) values ($1,$2,$3,$4,$5) returning id",
      [await nextStudentNo(q), i.name.trim(), today, dueDay, i.current_belt_id],
    )).rows[0];
    const fam = (await q.query<{ id: string }>("insert into families(family_code) values ($1) returning id", [await nextFamilyCode(q)])).rows[0].id;
    await q.query("insert into family_memberships(family_id, student_id, from_date) values ($1,$2,$3)", [fam, s.id, today]);
    await q.query("insert into student_status_history(student_id, status, from_date, changed_by) values ($1,'Active',$2,$3)", [s.id, today, actor]);
    if (i.monthly_fee != null) await q.query("insert into student_fee_settings(student_id, category_id, amount, effective_from) values ($1,$2,$3,$4)", [s.id, await tuitionCategory(q), i.monthly_fee, today]);
    await q.query("insert into student_batch_history(student_id, batch_id, from_date) values ($1,$2,$3)", [s.id, await allStudentsGroup(q), today]);
    if (i.contact_mobile) await setContact(q, actor, s.id, i.name, i.contact_mobile, i.parent_name ?? null);
    await audit(q, actor, "student.create", "students", s.id, undefined, i);
    return s.id;
  });
}

export async function updateStudent(actor: string, id: string, i: StudentInput) {
  validate(i);
  const db = await getDb();
  return db.tx(async (q) => {
    const before = (await q.query<Record<string, unknown>>("select * from students where id = $1 and status <> 'Inactive' for update", [id])).rows[0];
    if (!before) throw new AppError("NOT_FOUND", "Student not found.");
    await checkBelt(q, i.current_belt_id);
    await q.query("update students set name=$2, current_belt_id=$3 where id=$1", [id, i.name.trim(), i.current_belt_id]);
    await applyFeeContact(q, actor, id, i.name, i);
    await audit(q, actor, "student.update", "students", id, before, i);
  });
}

async function applyFeeContact(q: Q, actor: string, id: string, name: string, i: Partial<FeeContact>) {
  if (i.due_day !== undefined) await q.query("update students set due_day=$2 where id=$1", [id, i.due_day]);
  if (i.monthly_fee != null) {
    const cat = await tuitionCategory(q);
    const fee = (await q.query<{ amount: number }>("select amount from student_fee_settings where student_id=$1 and category_id=$2 order by effective_from desc, created_at desc limit 1", [id, cat])).rows[0];
    if (fee?.amount !== i.monthly_fee) {
      // A new fee applies from today; invoices already raised keep their amounts.
      await q.query(
        `insert into student_fee_settings(student_id, category_id, amount, effective_from) values ($1,$2,$3,$4)
         on conflict (student_id, category_id, effective_from) do update set amount = excluded.amount`,
        [id, cat, i.monthly_fee, istToday()],
      );
    }
  }
  if (i.contact_mobile !== undefined) await setContact(q, actor, id, name, i.contact_mobile, i.parent_name ?? null);
}

/** The student's own monthly fee, due day and WhatsApp contact (edited on the student's page). */
export async function saveFeeContact(actor: string, id: string, i: FeeContact) {
  validateFeeContact(i);
  const db = await getDb();
  return db.tx(async (q) => {
    const before = (await q.query<{ name: string }>("select * from students where id = $1 and status <> 'Inactive' for update", [id])).rows[0];
    if (!before) throw new AppError("NOT_FOUND", "Student not found.");
    await applyFeeContact(q, actor, id, before.name, i);
    await audit(q, actor, "student.fee_contact", "students", id, undefined, i);
  });
}

/**
 * Deletes a student. A student with invoices or payments is removed from every list but their fee records are kept,
 * because payments and receipts can never be erased. Otherwise every record of the student is erased.
 */
export async function deleteStudent(actor: string, id: string): Promise<"deleted" | "removed"> {
  const db = await getDb();
  return db.tx(async (q) => {
    const s = (await q.query<Record<string, unknown>>("select * from students where id=$1 and status <> 'Inactive' for update", [id])).rows[0];
    if (!s) throw new AppError("NOT_FOUND", "Student not found.");
    const hasMoney = (await q.query("select 1 from invoice_items where student_id=$1 union all select 1 from imported_invoices where student_id=$1 union all select 1 from imported_payments where student_id=$1 limit 1", [id])).rows.length > 0;
    if (hasMoney) {
      await q.query("update students set status='Inactive' where id=$1", [id]);
      const today = istToday();
      await q.query("update student_batch_history set to_date = greatest($2::date, from_date) where student_id=$1 and to_date is null", [id, today]);
      await audit(q, actor, "student.remove", "students", id, s, { kept: "fee records" });
      return "removed";
    }
    const fams = (await q.query<{ family_id: string }>("select family_id from family_memberships where student_id=$1", [id])).rows.map((r) => r.family_id);
    for (const t of ["attendance_records", "grading_records", "student_notes", "student_fee_settings", "student_batch_history", "student_status_history", "guardian_student_links", "family_memberships"])
      await q.query(`delete from ${t} where student_id=$1`, [id]);
    await q.query("delete from students where id=$1", [id]);
    await q.query(
      "delete from families f where f.id = any($1::uuid[]) and not exists (select 1 from family_memberships m where m.family_id=f.id) and not exists (select 1 from invoices i where i.family_id=f.id)",
      [fams],
    );
    await audit(q, actor, "student.delete", "students", id, s);
    return "deleted";
  });
}

export async function addNote(actor: string, studentId: string, type: string, text: string) {
  if (!["note", "achievement"].includes(type)) throw new AppError("TYPE", "Choose note or achievement.");
  if (!text.trim()) throw new AppError("REQUIRED", "Write the note first.", "text");
  const db = await getDb();
  return db.tx(async (q) => {
    const r = (await q.query<{ id: string }>("insert into student_notes(student_id, type, text) values ($1,$2,$3) returning id", [studentId, type, text.trim()])).rows[0];
    await audit(q, actor, "student.note", "student_notes", r.id, undefined, { type });
  });
}

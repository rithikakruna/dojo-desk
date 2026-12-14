// Attendance (R07, 4.11, O08–O09), belts and grading (R08, O10), calendar (R09, O11).
import { getDb } from "../db";
import { audit } from "../audit";
import { AppError } from "../errors";
import { istToday } from "../format";
import { allStudentsGroup } from "./students";

export const MARKS = ["Present", "Absent", "Leave", "Late"] as const;

/** Active students who had joined by that date. */
export async function rosterFor(date: string) {
  const db = await getDb();
  const batchId = await allStudentsGroup(db);
  return (await db.query<{ id: string; name: string; admission_no: string }>(
    `select s.id, s.name, s.admission_no from student_batch_history h join students s on s.id = h.student_id
     where h.batch_id = $1 and h.from_date <= $2 and (h.to_date is null or h.to_date > $2) and s.status = 'Active'
     order by s.name`,
    [batchId, date],
  )).rows;
}

/** O08: saves a session, or a correction to it. Old and new values go to the audit log (AT11). */
export async function saveAttendance(actor: string, date: string, start: string, marks: Record<string, string>) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError("DATE", "Choose a date.");
  if (date > istToday()) throw new AppError("DATE", "Attendance cannot be saved for a future date.");
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(start)) throw new AppError("TIME", "Choose a session time.");
  for (const v of Object.values(marks)) if (!MARKS.includes(v as never)) throw new AppError("MARK", "Each student needs Present, Absent, Leave or Late.");
  const ids = Object.keys(marks);
  if (!ids.length) throw new AppError("EMPTY", "There are no students to mark.");
  const db = await getDb();
  return db.tx(async (q) => {
    const batchId = await allStudentsGroup(q);
    const sess = (await q.query<{ id: string; state: string }>(
      `insert into attendance_sessions(batch_id, session_date, start_time, state, saved_by, saved_at) values ($1,$2,$3,'Saved',$4,now())
       on conflict (batch_id, session_date, start_time) do update set saved_by = excluded.saved_by, saved_at = now()
       returning id, state`,
      [batchId, date, start, actor],
    )).rows[0];
    if (sess.state === "Cancelled") throw new AppError("CANCELLED", "This class was marked cancelled, so no attendance can be saved for it.");
    const before = Object.fromEntries((await q.query<{ student_id: string; status: string }>("select student_id, status from attendance_records where session_id=$1", [sess.id])).rows.map((r) => [r.student_id, r.status]));
    for (const [sid, status] of Object.entries(marks)) {
      await q.query(
        `insert into attendance_records(session_id, student_id, status) values ($1,$2,$3)
         on conflict (session_id, student_id) do update set status = excluded.status`,
        [sess.id, sid, status],
      );
    }
    const changed = Object.keys(before).length > 0;
    await audit(q, actor, changed ? "attendance.correct" : "attendance.save", "attendance_sessions", sess.id, changed ? before : undefined, marks);
    return sess.id;
  });
}

/** O09: a class can be marked cancelled only before any record is saved (M9). */
export async function cancelClass(actor: string, date: string, start: string) {
  const db = await getDb();
  return db.tx(async (q) => {
    const batchId = await allStudentsGroup(q);
    const ex = (await q.query<{ id: string; state: string; n: number }>(
      "select s.id, s.state, (select count(*)::int from attendance_records r where r.session_id = s.id) n from attendance_sessions s where batch_id=$1 and session_date=$2 and start_time=$3",
      [batchId, date, start],
    )).rows[0];
    if (ex?.n) throw new AppError("HAS_RECORDS", "Attendance is already saved for this class, so it cannot be marked cancelled.");
    if (ex?.state === "Cancelled") throw new AppError("ALREADY", "This class is already marked cancelled.");
    const id = (await q.query<{ id: string }>("insert into attendance_sessions(batch_id, session_date, start_time, state, saved_by, saved_at) values ($1,$2,$3,'Cancelled',$4,now()) returning id", [batchId, date, start, actor])).rows[0].id;
    await audit(q, actor, "attendance.cancel_class", "attendance_sessions", id, undefined, { date, start });
  });
}

/** Scheduled sessions for a date that are neither saved nor cancelled ("attendance awaiting"). */
export async function pendingSessions(date: string) {
  const db = await getDb();
  return (await db.query<{ batch_id: string; batch: string; start_time: string; end_time: string }>(
    `select b.id batch_id, b.name batch, to_char(bs.start_time,'HH24:MI') start_time, to_char(bs.end_time,'HH24:MI') end_time
     from batch_schedules bs join batches b on b.id = bs.batch_id and b.active
     where bs.weekday = extract(dow from $1::date)
       and not exists (select 1 from attendance_sessions s where s.batch_id = b.id and s.session_date = $1 and s.start_time = bs.start_time)
     order by bs.start_time`,
    [date],
  )).rows;
}

// ---------------------------------------------------------------- belts and grading

export async function saveBelt(actor: string, id: string | null, name: string, order: number) {
  if (!name.trim()) throw new AppError("REQUIRED", "Belt name is required.", "name");
  if (!Number.isInteger(order)) throw new AppError("ORDER", "Order must be a whole number.", "sort_order");
  const db = await getDb();
  return db.tx(async (q) => {
    if (id) {
      const b = (await q.query("select * from belt_levels where id=$1", [id])).rows[0];
      await q.query("update belt_levels set name=$2, sort_order=$3 where id=$1", [id, name.trim(), order]);
      await audit(q, actor, "belt.update", "belt_levels", id, b, { name, order });
    } else {
      const r = (await q.query<{ id: string }>("insert into belt_levels(name, sort_order) values ($1,$2) returning id", [name.trim(), order])).rows[0];
      await audit(q, actor, "belt.create", "belt_levels", r.id, undefined, { name, order });
    }
  });
}

export type GradingInput = { student_id: string; to_belt_id: string | null; exam_date: string; result: string | null; certificate_ref: string | null; certificate_path?: string | null; eligibility_notes: string | null };

/** O10: a passed result updates the student's current belt; earlier records stay as history (AT13). */
export async function saveGrading(actor: string, id: string | null, i: GradingInput) {
  if (i.result && !["Passed", "Not passed"].includes(i.result)) throw new AppError("RESULT", "Choose a valid result.", "result");
  if (i.result && i.exam_date > istToday()) throw new AppError("RESULT", "A result cannot be recorded for a future exam date.", "result");
  if (i.result === "Passed" && !i.to_belt_id) throw new AppError("BELT", "Choose the belt awarded.", "to_belt_id");
  const db = await getDb();
  return db.tx(async (q) => {
    if (i.to_belt_id && !(await q.query("select 1 from belt_levels where id=$1", [i.to_belt_id])).rows.length) throw new AppError("BELT", "That belt does not exist.", "to_belt_id");
    const st = (await q.query<{ current_belt_id: string | null }>("select current_belt_id from students where id=$1 for update", [i.student_id])).rows[0];
    if (!st) throw new AppError("NOT_FOUND", "Student not found.", "student_id");
    let rid = id;
    if (id) {
      const b = (await q.query<Record<string, unknown>>("select * from grading_records where id=$1", [id])).rows[0];
      if (!b) throw new AppError("NOT_FOUND", "Record not found.");
      await q.query("update grading_records set to_belt_id=$2, exam_date=$3, result=$4, certificate_ref=$5, certificate_path=coalesce($6, certificate_path), eligibility_notes=$7 where id=$1", [
        id, i.to_belt_id, i.exam_date, i.result, i.certificate_ref, i.certificate_path ?? null, i.eligibility_notes,
      ]);
      await audit(q, actor, "grading.update", "grading_records", id, b, i);
    } else {
      rid = (await q.query<{ id: string }>(
        "insert into grading_records(student_id, from_belt_id, to_belt_id, exam_date, result, certificate_ref, certificate_path, eligibility_notes) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
        [i.student_id, st.current_belt_id, i.to_belt_id, i.exam_date, i.result, i.certificate_ref, i.certificate_path ?? null, i.eligibility_notes],
      )).rows[0].id;
      await audit(q, actor, "grading.create", "grading_records", rid, undefined, i);
    }
    if (i.result === "Passed" && i.to_belt_id && st.current_belt_id !== i.to_belt_id) {
      await q.query("update students set current_belt_id=$2 where id=$1", [i.student_id, i.to_belt_id]);
      await audit(q, actor, "student.belt", "students", i.student_id, { current_belt_id: st.current_belt_id }, { current_belt_id: i.to_belt_id, grading_record: rid });
    }
    return rid;
  });
}

// ---------------------------------------------------------------- calendar

export const EVENT_TYPES = ["event", "grading", "reminder", "holiday", "other"] as const;

export async function saveEvent(actor: string, i: { title: string; type: string; starts_at: string; ends_at: string | null }) {
  if (!i.title.trim()) throw new AppError("REQUIRED", "Title is required.", "title");
  if (!EVENT_TYPES.includes(i.type as never)) throw new AppError("TYPE", "Choose a type.", "type");
  const s = Date.parse(i.starts_at), e = i.ends_at ? Date.parse(i.ends_at) : null;
  if (isNaN(s)) throw new AppError("DATE", "Enter a valid start.", "starts_at");
  if (e !== null && (isNaN(e) || e <= s)) throw new AppError("DATE", "The end must be after the start.", "ends_at");
  const db = await getDb();
  return db.tx(async (q) => {
    const r = (await q.query<{ id: string }>("insert into calendar_events(title, type, starts_at, ends_at) values ($1,$2,$3,$4) returning id", [i.title.trim(), i.type, new Date(s).toISOString(), e ? new Date(e).toISOString() : null])).rows[0];
    await audit(q, actor, "calendar.create", "calendar_events", r.id, undefined, i);
  });
}

export async function deleteEvent(actor: string, id: string) {
  const db = await getDb();
  return db.tx(async (q) => {
    const b = (await q.query("select * from calendar_events where id=$1", [id])).rows[0];
    if (!b) throw new AppError("NOT_FOUND", "Event not found.");
    await q.query("delete from calendar_events where id=$1", [id]);
    await audit(q, actor, "calendar.delete", "calendar_events", id, b);
  });
}

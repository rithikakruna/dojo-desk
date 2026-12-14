import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtDateTime, istToday } from "@/lib/format";
import { MARKS, rosterFor } from "@/lib/services/classes";
import { allStudentsGroup } from "@/lib/services/students";
import { ActionForm, Submit } from "@/components/action-form";
import { MarkAll } from "@/components/mark-all";
import { Badge, Card, EmptyState, Input, LinkButton, Notice, PageHeader, cx } from "@/components/ui";
import { cancelClassAction, saveAttendanceAction } from "@/app/actions/classes";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Attendance" };

const tone: Record<string, string> = { Present: "peer-checked:bg-success/15 peer-checked:text-success peer-checked:border-success/40", Absent: "peer-checked:bg-danger/15 peer-checked:text-danger peer-checked:border-danger/40", Leave: "peer-checked:bg-info/15 peer-checked:text-info peer-checked:border-info/40", Late: "peer-checked:bg-warning/15 peer-checked:text-warning peer-checked:border-warning/40" };

export default async function AttendancePage({ searchParams }: PageProps<"/attendance">) {
  await requireMaster();
  const sp = await searchParams;
  const today = istToday();
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const db = await getDb();
  const batch = await allStudentsGroup(db); // batches were removed: one list with every student
  const weekday = new Date(date + "T00:00:00Z").getUTCDay();
  const slots = (await db.query<{ start: string; end: string | null; state: string | null; saved_at: string | null; saved_by: string | null }>(
    `select t.start, t.end, s.state, s.saved_at, m.name saved_by from (
        select to_char(start_time,'HH24:MI') start, to_char(end_time,'HH24:MI') "end" from batch_schedules where batch_id=$1 and weekday=$3
        union select to_char(start_time,'HH24:MI'), null from attendance_sessions where batch_id=$1 and session_date=$2
          and start_time not in (select start_time from batch_schedules where batch_id=$1 and weekday=$3)) t
     left join attendance_sessions s on s.batch_id=$1 and s.session_date=$2 and to_char(s.start_time,'HH24:MI') = t.start
     left join master_profiles m on m.id = s.saved_by order by t.start`,
    [batch, date, weekday],
  )).rows;
  const start = typeof sp.start === "string" && /^\d{2}:\d{2}$/.test(sp.start) ? sp.start : slots.find((s) => !s.state)?.start ?? slots[0]?.start ?? "00:00"; // no class time set: one session for the day
  const slot = slots.find((s) => s.start === start);
  const roster = await rosterFor(date);
  const existing = Object.fromEntries((await db.query<{ student_id: string; status: string }>(
    "select r.student_id, r.status from attendance_records r join attendance_sessions s on s.id=r.session_id where s.batch_id=$1 and s.session_date=$2 and to_char(s.start_time,'HH24:MI')=$3",
    [batch, date, start],
  )).rows.map((r) => [r.student_id, r.status]));
  // Students with a saved record who have since been removed still appear, so a correction can include them.
  const extra = (await db.query<{ id: string; name: string; admission_no: string }>(
    "select s.id, s.name, s.admission_no from attendance_records r join attendance_sessions a on a.id=r.session_id join students s on s.id=r.student_id where a.batch_id=$1 and a.session_date=$2 and to_char(a.start_time,'HH24:MI')=$3",
    [batch, date, start],
  )).rows.filter((e) => !roster.some((r) => r.id === e.id));
  const students = [...roster, ...extra];
  const q = (o: Record<string, string>) => "/attendance?" + new URLSearchParams({ date, ...o }).toString();

  return (
    <>
      <PageHeader title="Attendance" description="Choose the date. Everyone starts as Absent — set Present, Leave or Late, then save." actions={<LinkButton href="/attendance/history">Attendance records</LinkButton>} />
      <>
          <form className="mb-4 grid grid-cols-2 gap-2 md:flex">
            <Input type="date" name="date" defaultValue={date} max={today} aria-label="Date" className="md:w-44" />
            <button className="col-span-2 min-h-10 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold">Show</button>
          </form>
          <div className="mb-4 flex flex-wrap gap-2" aria-label="Sessions">
            {slots.map((s) => (
              <Link key={s.start} href={q({ start: s.start })} aria-current={s.start === start ? "true" : undefined}
                className={cx("rounded-lg border px-3 py-2 text-sm", s.start === start ? "border-gold bg-gold-soft text-gold-strong" : "border-line bg-surface text-muted hover:text-ink")}>
                <span className="num">{s.start === "00:00" ? "Day session" : `${s.start}${s.end ? `–${s.end}` : ""}`}</span>
                <span className="ml-2 text-xs">{s.state === "Saved" ? "✓ saved" : s.state === "Cancelled" ? "cancelled" : "pending"}</span>
              </Link>
            ))}
            <form className="flex gap-1">
              <input type="hidden" name="date" value={date} />
              <Input type="time" name="start" aria-label="Extra session time" className="w-32" />
              <button className="rounded-lg border border-line-strong px-3 text-xs text-muted">Extra session</button>
            </form>
          </div>
          {!slots.length && <p className="mb-3 text-xs text-faint">Attendance is taken once for the whole day. To record a separate class, add an extra session time.</p>}
          {start && slot?.state === "Cancelled" && <Notice tone="warning">This class was marked cancelled. It is left out of pending attendance and counts.</Notice>}
          {start && slot?.state !== "Cancelled" && (
            students.length === 0 ? <EmptyState title="No students yet" action={<LinkButton href="/students/new" variant="primary">Add Student</LinkButton>} /> : (
              <Card title={`All students · ${fmtDate(date)}${start === "00:00" ? "" : ` · ${start}`}`} actions={slot?.state === "Saved" ? <Badge tone="success">Saved by {slot.saved_by}, {fmtDateTime(slot.saved_at)}</Badge> : <Badge tone="info">Not saved yet</Badge>}>
                <ActionForm action={saveAttendanceAction}>
                  <input type="hidden" name="date" value={date} /><input type="hidden" name="start" value={start} />
                  <div className="mb-3 flex flex-wrap gap-2"><MarkAll value="Present" label="All present" /><MarkAll value="Absent" label="All absent" /></div>
                  <ul className="divide-y divide-line">
                    {students.map((s) => (
                      <li key={s.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-sm"><span className="font-medium">{s.name}</span> <span className="num text-xs text-faint">{s.admission_no}</span></span>
                        <fieldset className="grid grid-cols-4 gap-1.5" aria-label={`Mark for ${s.name}`}>
                          {MARKS.map((m) => (
                            <label key={m} className="relative">
                              <input type="radio" name={`m_${s.id}`} value={m} defaultChecked={(existing[s.id] ?? "Absent") === m} className="peer sr-only" />
                              <span className={cx("flex min-h-10 min-w-16 cursor-pointer items-center justify-center rounded-lg border border-line-strong px-2 text-xs text-muted peer-focus-visible:outline-2 peer-focus-visible:outline-gold", tone[m])}>{m}</span>
                            </label>
                          ))}
                        </fieldset>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Submit>{slot?.state === "Saved" ? "Save correction" : "Save attendance"}</Submit>
                    <span className="text-xs text-faint">{students.length} students</span>
                  </div>
                </ActionForm>
                {slot?.state !== "Saved" && (
                  <ActionForm action={cancelClassAction} confirm="Mark this class as cancelled? It will be left out of pending attendance and counts." className="mt-4 border-t border-line pt-4">
                    <input type="hidden" name="date" value={date} /><input type="hidden" name="start" value={start} />
                    <Submit variant="danger">Mark class cancelled</Submit>
                  </ActionForm>
                )}
              </Card>
            )
          )}
      </>
    </>
  );
}

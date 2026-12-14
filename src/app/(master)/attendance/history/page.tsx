import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtDateTime, istToday } from "@/lib/format";
import { Badge, Card, EmptyState, Input, PageHeader, statusTone } from "@/components/ui";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Attendance records" };

export default async function AttendanceHistory({ searchParams }: PageProps<"/attendance/history">) {
  await requireMaster();
  const sp = await searchParams;
  const month = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : istToday().slice(0, 7);
  const day = typeof sp.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : "";
  const db = await getDb();
  const sessions = (await db.query<{ id: string; session_date: string; start_time: string; state: string; saved_by: string | null; saved_at: string | null; present: number; late: number; leave: number; absent: number }>(
    `select s.id, s.session_date, to_char(s.start_time,'HH24:MI') start_time, s.state, m.name saved_by, s.saved_at,
            count(*) filter (where r.status='Present')::int present, count(*) filter (where r.status='Late')::int late,
            count(*) filter (where r.status='Leave')::int leave, count(*) filter (where r.status='Absent')::int absent
     from attendance_sessions s left join master_profiles m on m.id=s.saved_by left join attendance_records r on r.session_id=s.id
     where to_char(s.session_date,'YYYY-MM') = $1 and ($2 = '' or s.session_date::text = $2)
     group by s.id, m.name order by s.session_date desc, s.start_time desc`,
    [day ? day.slice(0, 7) : month, day],
  )).rows;
  const counts = (await db.query<{ id: string; name: string; present: number; late: number; leave: number; absent: number }>(
    `select st.id, st.name, count(*) filter (where r.status='Present')::int present, count(*) filter (where r.status='Late')::int late,
            count(*) filter (where r.status='Leave')::int leave, count(*) filter (where r.status='Absent')::int absent
     from attendance_records r join attendance_sessions s on s.id=r.session_id join students st on st.id=r.student_id
     where to_char(s.session_date,'YYYY-MM') = $1 and ($2 = '' or s.session_date::text = $2) and s.state = 'Saved'
     group by st.id order by st.name`,
    [day ? day.slice(0, 7) : month, day],
  )).rows;
  const corrections = (await db.query<{ created_at: string; actor: string | null; row_id: string; before: Record<string, string>; after: Record<string, string> }>(
    `select a.created_at, m.name actor, a.row_id, a.before, a.after from audit_logs a left join master_profiles m on m.id=a.actor_id
     join attendance_sessions s on s.id = a.row_id
     where a.action='attendance.correct' and to_char(s.session_date,'YYYY-MM') = $1 order by a.created_at desc limit 50`,
    [month],
  )).rows;
  const names = Object.fromEntries((await db.query<{ id: string; name: string }>("select id, name from students")).rows.map((r) => [r.id, r.name]));

  return (
    <>
      <PageHeader title="Attendance records" description="Daily and per-student attendance, with every correction. Pick a month, or one day." back={{ href: "/attendance", label: "Attendance" }} />
      <form className="mb-5 grid grid-cols-2 gap-2 md:flex">
        <Input type="month" name="month" defaultValue={month} aria-label="Month" className="md:w-44" />
        <Input type="date" name="day" defaultValue={day} aria-label="One day only (optional)" title="One day only (optional)" className="md:w-44" />
        <button className="col-span-2 min-h-10 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold">Show</button>
      </form>
      {sessions.length === 0 ? <EmptyState title="No attendance yet" body="Nothing was saved for this month." /> : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Sessions" pad={false}>
            <table className="dd-table"><thead><tr><th>Date</th><th className="r">P</th><th className="r">Late</th><th className="r">Leave</th><th className="r">A</th></tr></thead>
              <tbody>{sessions.map((s) => (
                <tr key={s.id}>
                  <td data-label=""><Link className="hover:text-gold" href={`/attendance?date=${s.session_date}&start=${s.start_time}`}>{fmtDate(s.session_date)}{s.start_time === "00:00" ? "" : ` · ${s.start_time}`}</Link>{s.state === "Cancelled" && <> <Badge>Cancelled</Badge></>}</td>
                  <td data-label="Present" className="r num">{s.present}</td><td data-label="Late" className="r num">{s.late}</td><td data-label="Leave" className="r num">{s.leave}</td><td data-label="Absent" className="r num">{s.absent}</td>
                </tr>))}</tbody>
            </table>
          </Card>
          <div className="space-y-5">
            <Card title={day ? `Per student on ${fmtDate(day)}` : "Monthly counts per student"} pad={false}>
              <table className="dd-table"><thead><tr><th>Student</th><th className="r">Present</th><th className="r">Late</th><th className="r">Leave</th><th className="r">Absent</th></tr></thead>
                <tbody>{counts.map((c) => <tr key={c.id}><td data-label=""><Link href={`/students/${c.id}?tab=attendance`} className="hover:text-gold">{c.name}</Link></td><td data-label="Present" className="r num">{c.present}</td><td data-label="Late" className="r num">{c.late}</td><td data-label="Leave" className="r num">{c.leave}</td><td data-label="Absent" className="r num">{c.absent}</td></tr>)}</tbody>
              </table>
            </Card>
            <Card title="Corrections">
              {corrections.length ? (
                <ul className="space-y-3 text-sm">
                  {corrections.map((c, i) => (
                    <li key={i}>
                      <div className="text-xs text-faint">{c.actor ?? "—"} · {fmtDateTime(c.created_at)}</div>
                      {Object.entries(c.after).filter(([k, v]) => c.before?.[k] !== v).map(([k, v]) => (
                        <div key={k}>{names[k] ?? "Student"}: <Badge tone={statusTone(c.before?.[k] ?? "")}>{c.before?.[k] ?? "—"}</Badge> → <Badge tone={statusTone(v)}>{v}</Badge></div>
                      ))}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted">No corrections this month.</p>}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

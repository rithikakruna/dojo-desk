import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { attendancePct, istToday, rupees, fmtDate, fmtDateTime, fmtMonth } from "@/lib/format";
import { reminderLists } from "@/lib/services/reminders";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Stat, statusTone } from "@/components/ui";
import { CollectionChart } from "@/components/collection-chart";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

/** Every number here is read from the database on each visit; nothing is hard-coded. */
export default async function Dashboard() {
  const me = await requireMaster();
  const db = await getDb();
  const today = istToday();
  const month = today.slice(0, 7);
  const n = (await db.query<{ students: number; present: number; absent: number; marked: number; collected: number; outstanding: number; overdue: number; overdue_n: number }>(
    `select (select count(*)::int from students where status <> 'Inactive') students,
            (select count(*)::int from attendance_records r join attendance_sessions s on s.id=r.session_id where s.session_date=$1 and r.status in ('Present','Late')) present,
            (select count(*)::int from attendance_records r join attendance_sessions s on s.id=r.session_id where s.session_date=$1 and r.status in ('Absent','Leave')) absent,
            (select count(*)::int from attendance_records r join attendance_sessions s on s.id=r.session_id where s.session_date=$1) marked,
            (select coalesce(sum(amount),0)::int from payments p where to_char(payment_date,'YYYY-MM') = $2 and not exists (select 1 from payment_reversals r where r.payment_id=p.id)) collected,
            (select coalesce(sum(balance),0)::int from invoice_summaries where cancelled_at is null) outstanding,
            (select coalesce(sum(balance),0)::int from invoice_summaries where cancelled_at is null and balance > 0 and due_date < ist_today()) overdue,
            (select count(*)::int from invoice_summaries where cancelled_at is null and balance > 0 and due_date < ist_today()) overdue_n`,
    [today, month],
  )).rows[0];
  const lists = await reminderLists(7);
  const upcoming = [...lists.dueToday, ...lists.upcoming];
  const recent = (await db.query<{ id: string; invoice_id: string; payment_date: string; amount: number; method: string; student: string; reversed: boolean }>(
    `select p.id, p.invoice_id, p.payment_date::text, p.amount::int, p.method, exists (select 1 from payment_reversals x where x.payment_id=p.id) reversed,
            (select s.name from invoice_items ii join students s on s.id=ii.student_id where ii.invoice_id=p.invoice_id limit 1) student
     from payments p order by p.created_at desc limit 6`,
  )).rows;
  const att = (await db.query<{ sessions: number; present: number; late: number; leave: number; absent: number }>(
    `select count(distinct a.id)::int sessions,
            count(*) filter (where r.status='Present')::int present, count(*) filter (where r.status='Late')::int late,
            count(*) filter (where r.status='Leave')::int leave, count(*) filter (where r.status='Absent')::int absent
     from attendance_sessions a join attendance_records r on r.session_id = a.id
     where a.state = 'Saved' and to_char(a.session_date,'YYYY-MM') = $1`,
    [month],
  )).rows[0];
  const activity = (await db.query<{ id: string; created_at: string; action: string; after: Record<string, unknown> | null }>(
    `select id, created_at::text, action, after from audit_logs
     where action not like 'auth.%' and action not like 'setup.%' order by created_at desc limit 8`,
  )).rows;
  const months = (await db.query<{ month: string; total: number }>(
    `select to_char(m, 'Mon') as month, coalesce((select sum(p.amount) from payments p where date_trunc('month', p.payment_date) = m
              and not exists (select 1 from payment_reversals r where r.payment_id = p.id)), 0)::bigint total
     from generate_series(date_trunc('month', $1::date) - interval '5 months', date_trunc('month', $1::date), interval '1 month') m order by m`,
    [today],
  )).rows;

  return (
    <>
      <PageHeader
        title={`Welcome, ${me.name.split(" ")[0]}`}
        description={fmtDate(today)}
        actions={<><LinkButton href="/attendance">Mark attendance</LinkButton><LinkButton href="/fees/record" variant="primary">Record payment</LinkButton></>}
      />
      {n.students === 0 ? (
        <EmptyState
          title="Let's set up your academy"
          body="1. Set up belt levels. 2. Add your students (name and belt). 3. Set each student's monthly fee and create the month's invoices."
          action={<div className="flex flex-wrap justify-center gap-2"><LinkButton href="/grading">Set up belts</LinkButton><LinkButton href="/students/new" variant="primary">Add Student</LinkButton></div>}
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Total students" value={n.students} href="/students" />
            <Stat label="Today's attendance" value={n.marked ? `${n.present} / ${n.marked}` : "Not marked"} hint={n.marked ? `Present or late · ${n.absent} absent or on leave` : "No attendance saved today"} href="/attendance" />
            <Stat label={`Fee collection · ${fmtMonth(`${month}-01`)}`} value={rupees(n.collected)} href="/fees/payments" />
            <Stat label="Total outstanding fees" value={rupees(n.outstanding)} href="/fees?show=owing" />
            <Stat label="Overdue payments" value={<span className={n.overdue_n ? "text-danger" : ""}>{n.overdue_n}</span>} hint={rupees(n.overdue)} href="/reminders?tab=overdue" />
            <Stat label="Due today" value={lists.dueToday.length} hint={rupees(lists.dueToday.reduce((a, r) => a + r.balance, 0))} href="/reminders?tab=today" />
            <Stat label="Upcoming fee reminders" value={lists.upcoming.length} hint="Due in the next 7 days" href="/reminders?tab=upcoming" />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Collections, last 6 months" className="lg:col-span-2" actions={<Link href="/reports?key=collection" className="text-xs font-medium text-gold hover:underline">Report</Link>}>
              {months.some((m) => m.total > 0) ? <CollectionChart data={months} /> : <p className="py-16 text-center text-sm text-muted">No payments recorded yet.</p>}
            </Card>
            <Card title="Recent payments" pad={false} actions={<Link href="/fees/payments" className="text-xs font-medium text-gold hover:underline">All</Link>}>
              {recent.length ? (
                <ul className="divide-y divide-line">
                  {recent.map((p) => (
                    <li key={p.id}>
                      <Link href={`/invoices/${p.invoice_id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-surface-2">
                        <span className="min-w-0"><span className="block truncate font-medium">{p.student}</span><span className="text-xs text-muted">{fmtDate(p.payment_date)} · {p.method === "Direct UPI" ? "UPI" : p.method}</span></span>
                        <span className="num shrink-0">{p.reversed ? <Badge tone="danger">Reversed</Badge> : rupees(p.amount)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="px-4 py-8 text-center text-sm text-muted">No payments yet.</p>}
            </Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title={`Attendance · ${fmtMonth(`${month}-01`)}`} actions={<Link href="/reports?key=monthly_attendance" className="text-xs font-medium text-gold hover:underline">Report</Link>}>
              {att.sessions ? (
                <div className="space-y-3">
                  <p className="num text-3xl font-semibold tracking-tight">{attendancePct(att)}</p>
                  <p className="text-xs text-muted">Present or late, out of all marked classes except leave · {att.sessions} class{att.sessions === 1 ? "" : "es"} this month</p>
                  <dl className="grid grid-cols-4 gap-2 text-center text-xs">
                    {([["Present", att.present], ["Late", att.late], ["Leave", att.leave], ["Absent", att.absent]] as const).map(([k, v]) => (
                      <div key={k} className="rounded-lg border border-line px-1 py-2"><dt className="text-muted">{k}</dt><dd className="num mt-0.5 text-sm font-medium text-ink">{v}</dd></div>
                    ))}
                  </dl>
                </div>
              ) : <p className="py-8 text-center text-sm text-muted">No attendance saved this month.</p>}
            </Card>
            <Card title="Recent activity" pad={false} className="lg:col-span-2" actions={<Link href="/settings/audit" className="text-xs font-medium text-gold hover:underline">All</Link>}>
              {activity.length ? (
                <ul className="divide-y divide-line">
                  {activity.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0 truncate">{describe(a.action, a.after)}</span>
                      <span className="shrink-0 text-xs text-muted">{fmtDateTime(a.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="px-4 py-8 text-center text-sm text-muted">Nothing yet.</p>}
            </Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Overdue fees" pad={false} actions={<Link href="/reminders?tab=overdue" className="text-xs font-medium text-gold hover:underline">Reminders</Link>}>
              {lists.overdue.length ? (
                <ul className="divide-y divide-line">
                  {lists.overdue.slice(0, 6).map((d) => (
                    <li key={d.invoice_id}>
                      <Link href={`/invoices/${d.invoice_id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-surface-2">
                        <span className="min-w-0 truncate">{d.student_name} · {fmtMonth(d.billing_month)}</span>
                        <span className="num shrink-0 text-danger">{rupees(d.balance)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="px-4 py-8 text-center text-sm text-muted">Nothing is overdue.</p>}
            </Card>
            <Card title="Upcoming fee reminders (next 7 days)" pad={false} actions={<Link href="/reminders?tab=upcoming" className="text-xs font-medium text-gold hover:underline">Reminders</Link>}>
              {upcoming.length ? (
                <ul className="divide-y divide-line">
                  {upcoming.slice(0, 6).map((d) => (
                    <li key={d.invoice_id}>
                      <Link href={`/invoices/${d.invoice_id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-surface-2">
                        <span className="min-w-0 truncate">{d.student_name} · due {fmtDate(d.due_date)}</span>
                        <span className="flex shrink-0 items-center gap-2"><Badge tone={statusTone(d.status)}>{d.status}</Badge><span className="num">{rupees(d.balance)}</span></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="px-4 py-8 text-center text-sm text-muted">No fees due in the next 7 days.</p>}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

/** Plain words for the audit log's action codes. */
function describe(action: string, after: Record<string, unknown> | null): string {
  const a = after ?? {};
  const name = typeof a.name === "string" ? a.name : typeof a.student === "string" ? a.student : "";
  const amount = typeof a.amount === "number" ? ` ${rupees(a.amount)}` : "";
  const map: Record<string, string> = {
    "student.create": `Student added${name ? `: ${name}` : ""}`,
    "student.update": `Student edited${name ? `: ${name}` : ""}`,
    "student.fee_contact": "Student fee or contact changed",
    "student.delete": "Student deleted",
    "student.remove": "Student removed (fee history kept)",
    "invoice.raise": `Invoice created${name ? ` for ${name}` : ""}`,
    "invoice.raise_replacement": `Replacement invoice created${name ? ` for ${name}` : ""}`,
    "invoice.cancel": "Invoice cancelled",
    "payment.record": `Payment recorded${amount}`,
    "payment.reverse": `Payment reversed${amount}`,
    "attendance.save": "Attendance saved",
    "attendance.correct": "Attendance corrected",
    "attendance.cancel_class": "Class cancelled",
    "batch.create": "Batch created",
    "batch.update": "Batch edited",
    "batch.delete": "Batch deleted",
    "student.move_batch": "Student moved to another batch",
    "student.belt": "Belt changed",
    "grading.create": "Grading recorded",
    "reminder.whatsapp_opened": "WhatsApp reminder opened",
    "settings.academy": "Academy details changed",
    "settings.fees": "Fee settings changed",
  };
  return map[action] ?? action.replace(/[._]/g, " ");
}

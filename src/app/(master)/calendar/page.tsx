import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtMonth, istToday } from "@/lib/format";
import { EVENT_TYPES } from "@/lib/services/classes";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Input, LinkButton, PageHeader, Select } from "@/components/ui";
import { deleteEventAction, saveEventAction } from "@/app/actions/classes";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Calendar" };

type Item = { key: string; date: string; time: string | null; end: string | null; title: string; type: string; id?: string; href?: string };

function shift(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  await requireMaster();
  const sp = await searchParams;
  const today = istToday();
  const month = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const db = await getDb();
  const events = (await db.query<{ id: string; title: string; type: string; date: string; time: string; end: string | null }>(
    `select id, title, type, to_char(starts_at at time zone 'Asia/Kolkata','YYYY-MM-DD') date, to_char(starts_at at time zone 'Asia/Kolkata','HH24:MI') time,
            to_char(ends_at at time zone 'Asia/Kolkata','HH24:MI') "end"
     from calendar_events where to_char(starts_at at time zone 'Asia/Kolkata','YYYY-MM') = $1 order by starts_at`,
    [month],
  )).rows;
  const exams = (await db.query<{ id: string; student_id: string; name: string; date: string; belt: string | null; result: string | null }>(
    "select g.id, g.student_id, s.name, g.exam_date::text date, b.name belt, g.result from grading_records g join students s on s.id=g.student_id left join belt_levels b on b.id=g.to_belt_id where to_char(g.exam_date,'YYYY-MM') = $1 order by g.exam_date",
    [month],
  )).rows;
  const items: Item[] = [
    ...events.map((e) => ({ key: e.id, id: e.id, date: e.date, time: e.time === "00:00" && !e.end ? null : e.time, end: e.end, title: e.title, type: e.type })),
    ...exams.map((g) => ({ key: g.id, date: g.date, time: null, end: null, title: `${g.name} — ${g.belt ?? "grading"}${g.result ? ` (${g.result})` : ""}`, type: "grading exam", href: `/students/${g.student_id}?tab=grading` })),
  ].sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
  const days = Object.entries(Object.groupBy(items, (i) => i.date));

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Academy events, holidays and grading exams."
        actions={
          <div className="flex items-center gap-1">
            <LinkButton href={`/calendar?month=${shift(month, -1)}`} aria-label="Previous month">‹</LinkButton>
            <span className="min-w-36 text-center text-sm">{fmtMonth(month)}</span>
            <LinkButton href={`/calendar?month=${shift(month, 1)}`} aria-label="Next month">›</LinkButton>
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {days.length === 0 ? <EmptyState title="Nothing scheduled" body={`No events or exams in ${fmtMonth(month)}.`} /> : (
            <div className="space-y-3">
              {days.map(([date, list]) => (
                <Card key={date} title={<span className={date === today ? "text-gold" : undefined}>{fmtDate(date)}{date === today && " · Today"}</span>} pad={false}>
                  <ul className="divide-y divide-line">
                    {list!.map((i) => (
                      <li key={i.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <span className="num w-24 shrink-0 text-muted">{i.time ? `${i.time}${i.end ? `–${i.end}` : ""}` : "All day"}</span>
                        <span className="flex-1">{i.href ? <Link className="hover:text-gold" href={i.href}>{i.title}</Link> : i.title}</span>
                        <Badge tone={i.type === "holiday" ? "warning" : i.type.startsWith("grading") ? "gold" : "neutral"}>{i.type}</Badge>
                        {i.id && (
                          <ActionForm action={deleteEventAction} confirm={`Remove "${i.title}"?`}>
                            <input type="hidden" name="id" value={i.id} />
                            <button className="text-xs text-faint hover:text-danger">Remove</button>
                          </ActionForm>
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          )}
        </div>
        <Card title="Add event">
          <ActionForm action={saveEventAction} resetOnSuccess className="space-y-3">
            <Field label="Title" required><Input name="title" required /><FieldError name="title" /></Field>
            <Field label="Type"><Select name="type" defaultValue="event">{EVENT_TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</Select></Field>
            <Field label="Date" required><Input type="date" name="date" required defaultValue={month === today.slice(0, 7) ? today : `${month}-01`} /><FieldError name="date" /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Start" hint="Empty = all day"><Input type="time" name="start_time" /></Field>
              <Field label="End"><Input type="time" name="end_time" /><FieldError name="ends_at" /></Field>
            </div>
            <Submit>Add event</Submit>
          </ActionForm>
          <p className="mt-3 text-xs text-faint">Grading exams appear here automatically from Belts &amp; Grading.</p>
        </Card>
      </div>
    </>
  );
}

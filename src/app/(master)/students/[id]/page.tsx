import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtMonth, maskMobile, rupees } from "@/lib/format";
import { signedUrl } from "@/lib/storage";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { Badge, BeltChip, Card, DL, EmptyState, Field, Input, LinkButton, PageHeader, Select, Stat, Tabs, Textarea, statusTone } from "@/components/ui";
import { addNoteAction, deleteStudentAction, saveFeeContactAction } from "@/app/actions/students";
import { attendancePct } from "@/lib/format";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

type S = { id: string; name: string; admission_no: string; admission_date: string; due_day: number; belt: string | null; monthly_fee: number | null; parent: string | null; mobile: string | null; photo_path: string | null };

export async function generateMetadata({ params }: PageProps<"/students/[id]">) {
  await io(); // titles come from the database, read per request
  const { id } = await params;
  const db = await getDb();
  const s = (await db.query<{ name: string }>("select name from students where id::text=$1", [id])).rows[0];
  return { title: s?.name ?? "Student" };
}

export default async function StudentProfile({ params, searchParams }: PageProps<"/students/[id]">) {
  await requireMaster();
  const { id } = await params;
  const tab = ((await searchParams).tab as string) || "overview";
  const db = await getDb();
  const s = (await db.query<S>(
    `select s.id, s.name, s.admission_no, s.admission_date::text, s.due_day, s.photo_path, bl.name belt, g.name parent, g.mobile,
            (select amount from student_fee_settings sf join fee_categories c on c.id=sf.category_id where sf.student_id=s.id and c.type='Monthly Tuition' order by effective_from desc, sf.created_at desc limit 1)::int monthly_fee
     from students s
     left join belt_levels bl on bl.id=s.current_belt_id
     left join lateral (select g.name, g.mobile from guardian_student_links l join guardians g on g.id=l.guardian_id where l.student_id=s.id and l.revoked_at is null order by l.created_at limit 1) g on true
     where s.id::text = $1 and s.status <> 'Inactive'`,
    [id],
  )).rows[0];
  if (!s) notFound();
  const tabs = [["overview", "Overview"], ["fees", "Fees & payments"], ["attendance", "Attendance"], ["grading", "Grading"], ["notes", "Notes"]].map(([k, label]) => ({ key: k, href: `/students/${id}?tab=${k}`, label }));

  return (
    <>
      <PageHeader
        // eslint-disable-next-line @next/next/no-img-element -- private photo behind a short-lived signed link; the image optimizer would cache it
        title={<span className="flex items-center gap-3">{s.photo_path && <img src={signedUrl(s.photo_path)} alt="" className="h-10 w-10 rounded-full border border-line object-cover" />}{s.name}</span>}
        description={<span className="flex flex-wrap items-center gap-2"><span className="num">Student no. {s.admission_no}</span>·<BeltChip name={s.belt} /></span>}
        back={{ href: "/students", label: "Students" }}
        actions={
          <>
            <LinkButton href={`/fees/record?student=${id}`}>Record payment</LinkButton>
            <LinkButton href={`/students/${id}/edit`} variant="primary">Edit</LinkButton>
            <ActionForm action={deleteStudentAction.bind(null, id)} confirm={`Delete ${s.name}? This cannot be undone. If the student has invoices or payments, those money records are kept in fee history.`}>
              <Submit variant="danger">Delete</Submit>
            </ActionForm>
          </>
        }
      />
      <Tabs items={tabs} active={tab} />
      {tab === "overview" && <Overview s={s} />}
      {tab === "attendance" && <Attendance id={id} />}
      {tab === "fees" && <Fees s={s} />}
      {tab === "grading" && <Grading id={id} />}
      {tab === "notes" && <Notes id={id} />}
    </>
  );
}

async function Overview({ s }: { s: S }) {
  const db = await getDb();
  const money = (await db.query<{ balance: number; overdue: number; paid: number }>(
    `select coalesce(sum(i.balance),0)::int balance, coalesce(sum(i.balance) filter (where i.due_date < ist_today()),0)::int overdue, coalesce(sum(i.paid),0)::int paid
     from invoice_summaries i where i.cancelled_at is null and exists (select 1 from invoice_items ii where ii.invoice_id=i.id and ii.student_id=$1)`,
    [s.id],
  )).rows[0];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Outstanding balance" value={rupees(money.balance)} href={`/students/${s.id}?tab=fees`} />
        <Stat label="Overdue" value={<span className={money.overdue ? "text-danger" : ""}>{rupees(money.overdue)}</span>} />
        <Stat label="Paid so far" value={rupees(money.paid)} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-3">
          <DL items={[
            ["Student name", s.name],
            ["Belt", <BeltChip key="belt" name={s.belt} />],
            ["Joined", fmtDate(s.admission_date)],
            ["Monthly fee", s.monthly_fee === null ? "Academy default" : rupees(s.monthly_fee)],
            ["Fee due day", `${s.due_day} of every month`],
            ["Parent", s.parent ?? "—"],
            ["WhatsApp mobile", s.mobile ? maskMobile(s.mobile) : "Not added"],
          ]} />
        </Card>
      </div>
    </div>
  );
}

async function Attendance({ id }: { id: string }) {
  const db = await getDb();
  const months = (await db.query<{ month: string; present: number; late: number; leave: number; absent: number }>(
    `select to_char(date_trunc('month', a.session_date),'YYYY-MM-DD') as month,
            count(*) filter (where r.status='Present')::int present, count(*) filter (where r.status='Late')::int late,
            count(*) filter (where r.status='Leave')::int leave, count(*) filter (where r.status='Absent')::int absent
     from attendance_records r join attendance_sessions a on a.id=r.session_id where r.student_id=$1 group by 1 order by 1 desc`,
    [id],
  )).rows;
  const recent = (await db.query<{ session_date: string; status: string; start_time: string }>(
    "select a.session_date, r.status, to_char(a.start_time,'HH24:MI') start_time from attendance_records r join attendance_sessions a on a.id=r.session_id where r.student_id=$1 order by a.session_date desc, a.start_time desc limit 30",
    [id],
  )).rows;
  if (!recent.length) return <EmptyState title="Nothing recorded yet" />;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Monthly counts" pad={false} actions={<span className="text-xs text-faint">Attendance = present + late, out of all classes except leave</span>}>
        <table className="dd-table"><thead><tr><th>Month</th><th className="r">Present</th><th className="r">Late</th><th className="r">Leave</th><th className="r">Absent</th><th className="r">Attendance</th></tr></thead>
          <tbody>{months.map((m) => <tr key={m.month}><td data-label="">{fmtMonth(m.month)}</td><td data-label="Present" className="r num">{m.present}</td><td data-label="Late" className="r num">{m.late}</td><td data-label="Leave" className="r num">{m.leave}</td><td data-label="Absent" className="r num">{m.absent}</td><td data-label="Attendance" className="r num">{attendancePct(m)}</td></tr>)}</tbody>
        </table>
      </Card>
      <Card title="Recent sessions" pad={false}>
        <table className="dd-table"><tbody>{recent.map((r, i) => <tr key={i}><td data-label="">{fmtDate(r.session_date)}{r.start_time === "00:00" ? "" : ` · ${r.start_time}`}</td><td data-label="Status"><Badge tone={statusTone(r.status)}>{r.status}</Badge></td></tr>)}</tbody></table>
      </Card>
    </div>
  );
}

async function Fees({ s }: { s: S }) {
  const id = s.id;
  const db = await getDb();
  const invoices = (await db.query<{ id: string; number: string; billing_month: string | null; due_date: string | null; total: number; paid: number; balance: number; status: string }>(
    `select i.id, i.number, i.billing_month::text, i.due_date::text, i.total::int, i.paid::int, i.balance::int, i.status
     from invoice_summaries i where exists (select 1 from invoice_items ii where ii.invoice_id=i.id and ii.student_id=$1) order by i.billing_month desc nulls last, i.created_at desc`,
    [id],
  )).rows;
  const payments = (await db.query<{ id: string; payment_date: string; amount: number; method: string; reference: string | null; number: string; receipt_id: string | null; receipt: string | null; reversed: boolean }>(
    `select p.id, p.payment_date::text, p.amount::int, p.method, p.reference, i.number, r.id receipt_id, r.number receipt, exists (select 1 from payment_reversals x where x.payment_id=p.id) reversed
     from payments p join invoices i on i.id=p.invoice_id left join receipts r on r.payment_id=p.id
     where exists (select 1 from invoice_items ii where ii.invoice_id=i.id and ii.student_id=$1) order by p.payment_date desc, p.created_at desc`,
    [id],
  )).rows;
  const fees = (await db.query<{ amount: number; effective_from: string }>(
    "select sf.amount::int, sf.effective_from::text from student_fee_settings sf join fee_categories c on c.id=sf.category_id where sf.student_id=$1 and c.type='Monthly Tuition' order by sf.effective_from desc, sf.created_at desc",
    [id],
  )).rows;
  const open = invoices.filter((i) => i.status !== "Cancelled");
  return (
    <div className="space-y-5">
      <Card title="Fee and reminder details">
        <ActionForm action={saveFeeContactAction.bind(null, id)} className="grid gap-4 md:grid-cols-2">
          <Field label="Monthly fee (₹)" hint="Leave empty to use the academy default fee (Settings). A change applies from today; existing invoices keep their amounts.">
            <Input name="monthly_fee" inputMode="decimal" defaultValue={s.monthly_fee != null ? String(s.monthly_fee / 100) : ""} />
            <FieldError name="monthly_fee" />
          </Field>
          <Field label="Fee due day of the month (1–31)" hint="In a shorter month the last day is used.">
            <Input type="number" name="due_day" min={1} max={31} defaultValue={s.due_day} required />
            <FieldError name="due_day" />
          </Field>
          <Field label="Parent name">
            <Input name="parent_name" defaultValue={s.parent ?? ""} />
          </Field>
          <Field label="Parent WhatsApp mobile" hint="10-digit Indian mobile, used only to open WhatsApp reminders. Leave empty for none.">
            <Input name="contact_mobile" inputMode="tel" defaultValue={s.mobile?.replace(/^\+91/, "") ?? ""} />
            <FieldError name="contact_mobile" />
          </Field>
          <div className="md:col-span-2">
            <Submit>Save fee and reminder details</Submit>
          </div>
        </ActionForm>
      </Card>
      <Card title={`Monthly invoices · outstanding ${rupees(open.reduce((a, l) => a + l.balance, 0))}`} pad={false} actions={<Link href={`/invoices/new?student=${id}`} className="text-xs font-medium text-gold hover:underline">Create invoice</Link>}>
        {invoices.length ? (
          <table className="dd-table"><thead><tr><th>Invoice</th><th>Month</th><th>Due</th><th className="r">Total</th><th className="r">Paid</th><th className="r">Balance</th><th>Status</th></tr></thead>
            <tbody>{invoices.map((l) => (
              <tr key={l.id}>
                <td data-label=""><Link href={`/invoices/${l.id}`} className="font-medium text-gold hover:underline">{l.number}</Link></td>
                <td data-label="Month">{fmtMonth(l.billing_month)}</td><td data-label="Due">{fmtDate(l.due_date)}</td>
                <td data-label="Total" className="r num">{rupees(l.total)}</td><td data-label="Paid" className="r num">{rupees(l.paid)}</td><td data-label="Balance" className="r num">{rupees(l.balance)}</td>
                <td data-label="Status"><Badge tone={statusTone(l.status)}>{l.status}</Badge></td>
              </tr>))}</tbody>
          </table>
        ) : <p className="p-4 text-sm text-muted">No invoices yet. Use Create invoice above.</p>}
      </Card>
      <Card title="Payment history" pad={false}>
        {payments.length ? (
          <table className="dd-table"><thead><tr><th>Date</th><th>Invoice</th><th>Method</th><th className="r">Amount</th><th>Receipt</th></tr></thead>
            <tbody>{payments.map((p) => (
              <tr key={p.id}>
                <td data-label="">{fmtDate(p.payment_date)}</td><td data-label="Invoice">{p.number}</td>
                <td data-label="Method">{p.method === "Direct UPI" ? "UPI" : p.method}{p.reference ? <span className="text-faint"> · {p.reference}</span> : null}</td>
                <td data-label="Amount" className="r num">{rupees(p.amount)} {p.reversed && <Badge tone="danger">Reversed</Badge>}</td>
                <td data-label="Receipt">{p.receipt_id ? <a href={`/api/receipts/${p.receipt_id}/pdf`} target="_blank" className="text-gold hover:underline">{p.receipt}</a> : "—"}</td>
              </tr>))}</tbody>
          </table>
        ) : <p className="p-4 text-sm text-muted">No payments yet</p>}
      </Card>
      <Card title="Monthly fee history" pad={false}>
        {fees.length ? <table className="dd-table"><tbody>{fees.map((f, i) => <tr key={i}><td data-label="" className="num">{rupees(f.amount)}</td><td data-label="From" className="text-muted">from {fmtDate(f.effective_from)}</td></tr>)}</tbody></table> : <p className="p-4 text-sm text-muted">No fee of their own: the academy default fee is used.</p>}
      </Card>
    </div>
  );
}

async function Grading({ id }: { id: string }) {
  const db = await getDb();
  const rows = (await db.query<{ id: string; exam_date: string; from_belt: string | null; to_belt: string | null; result: string | null; certificate_ref: string | null; certificate_path: string | null; eligibility_notes: string | null }>(
    "select g.id, g.exam_date, fb.name from_belt, tb.name to_belt, g.result, g.certificate_ref, g.certificate_path, g.eligibility_notes from grading_records g left join belt_levels fb on fb.id=g.from_belt_id left join belt_levels tb on tb.id=g.to_belt_id where g.student_id=$1 order by g.exam_date desc",
    [id],
  )).rows;
  return (
    <Card title="Grading records" pad={false} actions={<Link href={`/grading?student=${id}`} className="text-xs text-gold hover:underline">Add record</Link>}>
      {rows.length ? (
        <table className="dd-table"><thead><tr><th>Exam date</th><th>From</th><th>To</th><th>Result</th><th>Certificate</th><th>Notes</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td data-label="">{fmtDate(r.exam_date)}</td><td data-label="From"><BeltChip name={r.from_belt} /></td><td data-label="To"><BeltChip name={r.to_belt} /></td>
              <td data-label="Result">{r.result ? <Badge tone={r.result === "Passed" ? "success" : "neutral"}>{r.result}</Badge> : <Badge tone="info">Upcoming</Badge>}</td>
              <td data-label="Certificate">{r.certificate_path ? <a className="text-gold hover:underline" href={signedUrl(r.certificate_path)}>{r.certificate_ref || "View"}</a> : r.certificate_ref ?? "—"}</td>
              <td data-label="Notes" className="text-muted">{r.eligibility_notes ?? "—"}</td>
            </tr>))}</tbody>
        </table>
      ) : <p className="p-4 text-sm text-muted">Nothing recorded yet</p>}
    </Card>
  );
}

async function Notes({ id }: { id: string }) {
  const db = await getDb();
  const notes = (await db.query<{ id: string; type: string; text: string; created_at: string }>("select id, type, text, created_at from student_notes where student_id=$1 order by created_at desc", [id])).rows;
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title="Add" className="lg:order-2">
        <ActionForm action={addNoteAction.bind(null, id)} resetOnSuccess className="space-y-3">
          <Field label="Type"><Select name="type"><option value="note">Note</option><option value="achievement">Achievement</option></Select></Field>
          <Field label="Text"><Textarea name="text" required /></Field>
          <Submit variant="secondary">Save</Submit>
        </ActionForm>
        <p className="mt-3 text-xs text-faint">Notes are visible only to you.</p>
      </Card>
      <div className="space-y-2 lg:col-span-2">
        {notes.length ? notes.map((n) => (
          <div key={n.id} className="rounded-lg border border-line bg-surface p-3 text-sm">
            <div className="mb-1 flex items-center gap-2 text-xs text-faint"><Badge tone={n.type === "achievement" ? "gold" : "neutral"}>{n.type}</Badge>{fmtDateTime(n.created_at)}</div>
            <p className="whitespace-pre-wrap">{n.text}</p>
          </div>
        )) : <EmptyState title="Nothing recorded yet" />}
      </div>
    </div>
  );
}

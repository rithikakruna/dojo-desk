import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtMonth, istToday, rupees } from "@/lib/format";
import { Badge, Card, EmptyState, Input, LinkButton, PageHeader, Select, Stat } from "@/components/ui";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Fees" };

type Row = { id: string; name: string; fee: number | null; due_day: number; balance: number; overdue: number; open: number; last_paid: string | null };

export default async function Fees({ searchParams }: PageProps<"/fees">) {
  await requireMaster();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const show = ["owing", "overdue"].includes(String(sp.show)) ? String(sp.show) : "";
  const db = await getDb();
  const month = istToday().slice(0, 7);
  const stats = (await db.query<{ due: number; overdue: number; overdue_n: number; collected: number; payments: number }>(
    `select (select coalesce(sum(balance),0) from invoice_summaries where cancelled_at is null)::int due,
            (select coalesce(sum(balance),0) from invoice_summaries where cancelled_at is null and balance > 0 and due_date < ist_today())::int overdue,
            (select count(*) from invoice_summaries where cancelled_at is null and balance > 0 and due_date < ist_today())::int overdue_n,
            (select coalesce(sum(p.amount),0) from payments p where to_char(p.payment_date,'YYYY-MM')=$1 and not exists (select 1 from payment_reversals r where r.payment_id=p.id))::int collected,
            (select count(*) from payments p where to_char(p.payment_date,'YYYY-MM')=$1 and not exists (select 1 from payment_reversals r where r.payment_id=p.id))::int payments`,
    [month],
  )).rows[0];
  const rows = (await db.query<Row>(
    `select s.id, s.name, s.due_day,
            (select amount from student_fee_settings sf join fee_categories c on c.id=sf.category_id where sf.student_id=s.id and c.type='Monthly Tuition' order by effective_from desc, sf.created_at desc limit 1)::int fee,
            coalesce(sum(i.balance),0)::int balance, coalesce(sum(i.balance) filter (where i.due_date < ist_today()),0)::int overdue,
            count(i.id) filter (where i.balance > 0)::int open,
            (select max(p.payment_date)::text from payments p join invoice_items ii on ii.invoice_id=p.invoice_id where ii.student_id=s.id) last_paid
     from students s
     left join lateral (select distinct ii.invoice_id from invoice_items ii where ii.student_id=s.id) x on true
     left join invoice_summaries i on i.id=x.invoice_id and i.cancelled_at is null
     where s.status <> 'Inactive' and ($1 = '' or s.name ilike '%'||$1||'%')
     group by s.id
     having ($2 = '' or ($2 = 'owing' and coalesce(sum(i.balance),0) > 0) or ($2 = 'overdue' and coalesce(sum(i.balance) filter (where i.due_date < ist_today()),0) > 0))
     order by coalesce(sum(i.balance) filter (where i.due_date < ist_today()),0) desc, coalesce(sum(i.balance),0) desc, s.name`,
    [q, show],
  )).rows;

  return (
    <>
      <PageHeader
        title="Fees"
        description="Each student's monthly fee, outstanding balance and payments. Payments are recorded by Cash or UPI."
        actions={<><LinkButton href="/fees/payments">Payment history</LinkButton><LinkButton href="/fees/record" variant="primary">Record payment</LinkButton></>}
      />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Total outstanding" value={rupees(stats.due)} href="/fees?show=owing" />
        <Stat label="Overdue" value={<span className={stats.overdue ? "text-danger" : ""}>{rupees(stats.overdue)}</span>} hint={`${stats.overdue_n} overdue invoice${stats.overdue_n === 1 ? "" : "s"}`} href="/fees?show=overdue" />
        <Stat label={`Collected · ${fmtMonth(`${month}-01`)}`} value={rupees(stats.collected)} hint={`${stats.payments} payment${stats.payments === 1 ? "" : "s"}`} href="/fees/payments" />
      </div>
      <form className="mb-3 flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder="Search student" aria-label="Search student" className="max-w-xs" />
        <Select name="show" defaultValue={show} aria-label="Show" className="w-52">
          <option value="">All students</option><option value="owing">With balance to pay</option><option value="overdue">With overdue fees</option>
        </Select>
        <button className="min-h-10 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold">Apply</button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title={q || show ? "No students match" : "No students yet"} body={q || show ? "Try a different filter." : "Add students and set their monthly fee."} />
      ) : (
        <Card pad={false}>
          <table className="dd-table">
            <thead><tr><th>Student</th><th className="r">Monthly fee</th><th>Due day</th><th className="r">Outstanding</th><th>Status</th><th>Last payment</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label=""><Link href={`/students/${r.id}?tab=fees`} className="font-medium hover:text-gold">{r.name}</Link></td>
                  <td data-label="Monthly fee" className="r num">{r.fee === null ? <span className="text-faint">Not set</span> : rupees(r.fee)}</td>
                  <td data-label="Due day" className="num text-muted">{r.due_day}</td>
                  <td data-label="Outstanding" className="r num font-medium">{rupees(r.balance)}</td>
                  <td data-label="Status">{r.overdue > 0 ? <Badge tone="danger">Overdue</Badge> : r.balance > 0 ? <Badge tone="info">Due</Badge> : <Badge tone="success">Clear</Badge>}</td>
                  <td data-label="Last payment" className="num text-muted">{r.last_paid ? fmtDate(r.last_paid) : "—"}</td>
                  <td data-label="">{r.balance > 0 && <Link href={`/fees/record?student=${r.id}`} className="text-xs font-medium text-gold hover:underline">Record payment</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtMonth, istToday, rupees } from "@/lib/format";
import { Badge, Card, EmptyState, Input, LinkButton, PageHeader, Select, statusTone } from "@/components/ui";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Invoices" };

const STATUSES = ["Unpaid", "Partially Paid", "Overdue", "Paid", "Cancelled"];

export default async function Invoices({ searchParams }: PageProps<"/invoices">) {
  await requireMaster();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const status = typeof sp.status === "string" && STATUSES.includes(sp.status) ? sp.status : "";
  const month = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : "";
  const db = await getDb();
  const rows = (await db.query<{ id: string; number: string; billing_month: string | null; due_date: string | null; invoice_date: string; total: number; paid: number; balance: number; status: string; student: string; student_id: string }>(
    `select i.id, i.number, i.billing_month::text, i.due_date::text, (i.created_at at time zone 'Asia/Kolkata')::date::text invoice_date,
            i.total::int, i.paid::int, i.balance::int, i.status, s.name student, s.id student_id
     from invoice_summaries i
     join lateral (select ii.student_id from invoice_items ii where ii.invoice_id=i.id order by ii.created_at limit 1) x on true
     join students s on s.id=x.student_id
     where ($1 = '' or i.number ilike '%'||$1||'%' or s.name ilike '%'||$1||'%')
       and ($2 = '' or i.status = $2) and ($3 = '' or to_char(i.billing_month,'YYYY-MM') = $3)
     order by i.created_at desc limit 500`,
    [q, status, month],
  )).rows;
  const any = (await db.query("select 1 from invoices limit 1")).rows.length > 0;

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Monthly invoices for each student. An invoice is Paid only when the full amount is received."
        actions={<LinkButton href={`/invoices/new?month=${istToday().slice(0, 7)}`} variant="primary">Create monthly invoices</LinkButton>}
      />
      <form className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-[1fr_180px_170px_auto]" role="search">
        <Input name="q" defaultValue={q} placeholder="Search student or invoice number" aria-label="Search invoices" className="col-span-2 md:col-span-1" />
        <Select name="status" defaultValue={status} aria-label="Status"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</Select>
        <Input type="month" name="month" defaultValue={month} aria-label="Billing month" />
        <button className="col-span-2 min-h-10 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold md:col-span-1">Apply</button>
      </form>
      {!any ? (
        <EmptyState title="No invoices yet" body="Create this month's invoices. Each student with a monthly fee gets one." action={<LinkButton href={`/invoices/new?month=${istToday().slice(0, 7)}`} variant="primary">Create monthly invoices</LinkButton>} />
      ) : rows.length === 0 ? (
        <EmptyState title="No invoices found" body="Try a different search or filter." action={<LinkButton href="/invoices">Clear filters</LinkButton>} />
      ) : (
        <Card pad={false}>
          <table className="dd-table">
            <thead><tr><th>Invoice</th><th>Student</th><th>Month</th><th>Invoice date</th><th>Due</th><th className="r">Total</th><th className="r">Paid</th><th className="r">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label=""><Link className="num font-medium text-gold hover:underline" href={`/invoices/${r.id}`}>{r.number}</Link></td>
                  <td data-label="Student"><Link href={`/students/${r.student_id}?tab=fees`} className="hover:text-gold">{r.student}</Link></td>
                  <td data-label="Month">{r.billing_month ? fmtMonth(r.billing_month) : "—"}</td>
                  <td data-label="Invoice date" className="num text-muted">{fmtDate(r.invoice_date)}</td>
                  <td data-label="Due" className="num text-muted">{fmtDate(r.due_date)}</td>
                  <td data-label="Total" className="r num">{rupees(r.total)}</td>
                  <td data-label="Paid" className="r num">{rupees(r.paid)}</td>
                  <td data-label="Balance" className="r num font-medium">{rupees(r.balance)}</td>
                  <td data-label="Status"><Badge tone={statusTone(r.status)}>{r.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

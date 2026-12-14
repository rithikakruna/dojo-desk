import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getSettings } from "@/lib/services/settings";
import { pendingByStudent, reminderHistory, reminderLists, reminderText, whatsappLink, type DueRow } from "@/lib/services/reminders";
import { fmtDate, fmtDateTime, fmtMonth, rupees } from "@/lib/format";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { Badge, Card, EmptyState, Notice, PageHeader, Stat, Tabs, statusTone } from "@/components/ui";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Reminders" };

const TABS = [
  ["overdue", "Overdue"],
  ["today", "Due today"],
  ["upcoming", "Upcoming (7 days)"],
  ["partial", "Partially paid"],
  ["students", "Outstanding by student"],
  ["history", "Reminder history"],
] as const;

export default async function Reminders({ searchParams }: PageProps<"/reminders">) {
  await requireMaster();
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? String(sp.tab) : "overdue";
  const [lists, academy] = await Promise.all([reminderLists(7), getSettings()]);
  const link = (r: DueRow) => (r.mobile ? whatsappLink(r.mobile, reminderText(academy.display_name, r, lists.today)) : null);

  return (
    <>
      <PageHeader title="Reminders" description="Fees that are overdue, due today or coming up. WhatsApp opens with the message ready — you press Send." />
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Overdue" value={<span className={lists.overdue.length ? "text-danger" : ""}>{lists.overdue.length}</span>} hint={rupees(lists.overdue.reduce((a, r) => a + r.balance, 0))} href="/reminders?tab=overdue" />
        <Stat label="Due today" value={lists.dueToday.length} hint={rupees(lists.dueToday.reduce((a, r) => a + r.balance, 0))} href="/reminders?tab=today" />
        <Stat label="Upcoming in 7 days" value={lists.upcoming.length} hint={rupees(lists.upcoming.reduce((a, r) => a + r.balance, 0))} href="/reminders?tab=upcoming" />
      </div>
      <Tabs items={TABS.map(([k, label]) => ({ key: k, label, href: `/reminders?tab=${k}` }))} active={tab} />
      {tab === "overdue" && <DueTable rows={lists.overdue} link={link} empty="No overdue fees." />}
      {tab === "today" && <DueTable rows={lists.dueToday} link={link} empty="No fees are due today." />}
      {tab === "upcoming" && <DueTable rows={lists.upcoming} link={link} empty="No fees are due in the next 7 days." />}
      {tab === "partial" && <DueTable rows={lists.all.filter((r) => r.status === "Partially Paid")} link={link} empty="No partially paid invoices." />}
      {tab === "students" && <ByStudent rows={lists.all} />}
      {tab === "history" && <History />}
    </>
  );
}

function DueTable({ rows, link, empty }: { rows: DueRow[]; link: (r: DueRow) => string | null; empty: string }) {
  if (!rows.length) return <EmptyState title={empty} body="Invoices appear here once they are created and still have a balance." />;
  return (
    <Card pad={false}>
      <table className="dd-table">
        <thead><tr><th>Student</th><th>Invoice</th><th>Month</th><th>Due date</th><th className="r">Balance</th><th>Status</th><th>Last reminder</th><th></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.invoice_id}>
              <td data-label=""><Link href={`/students/${r.student_id}?tab=fees`} className="font-medium hover:text-gold">{r.student_name}</Link></td>
              <td data-label="Invoice"><Link href={`/invoices/${r.invoice_id}`} className="num text-gold hover:underline">{r.number}</Link></td>
              <td data-label="Month">{fmtMonth(r.billing_month)}</td>
              <td data-label="Due date" className="num">{fmtDate(r.due_date)}</td>
              <td data-label="Balance" className="r num font-medium">{rupees(r.balance)}</td>
              <td data-label="Status"><Badge tone={statusTone(r.status)}>{r.status}</Badge></td>
              <td data-label="Last reminder" className="text-xs text-muted">{r.last_opened ? `WhatsApp opened ${fmtDateTime(r.last_opened)}` : "None yet"}</td>
              <td data-label="">{r.mobile ? <WhatsAppButton invoiceId={r.invoice_id} href={link(r)} compact /> : <Link href={`/students/${r.student_id}?tab=fees`} className="text-xs text-gold hover:underline">Add WhatsApp number</Link>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function ByStudent({ rows }: { rows: DueRow[] }) {
  const list = pendingByStudent(rows);
  if (!list.length) return <EmptyState title="No pending fees" body="Every created invoice is fully paid." />;
  return (
    <Card pad={false}>
      <table className="dd-table">
        <thead><tr><th>Student</th><th className="r">Invoices</th><th className="r">Pending</th><th className="r">Overdue</th><th>Oldest due</th><th></th></tr></thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.student_id}>
              <td data-label=""><Link href={`/students/${s.student_id}?tab=fees`} className="font-medium hover:text-gold">{s.student_name}</Link></td>
              <td data-label="Invoices" className="r num">{s.invoices}</td>
              <td data-label="Pending" className="r num font-medium">{rupees(s.balance)}</td>
              <td data-label="Overdue" className={`r num ${s.overdue ? "text-danger" : "text-muted"}`}>{rupees(s.overdue)}</td>
              <td data-label="Oldest due" className="num">{fmtDate(s.oldest_due)}</td>
              <td data-label=""><Link href={`/fees/record?student=${s.student_id}`} className="text-xs font-medium text-gold hover:underline">Record payment</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

async function History() {
  const rows = await reminderHistory(200);
  return (
    <>
      <div className="mb-3"><Notice>History shows when you opened WhatsApp for a reminder. DOJO DESK cannot see whether you pressed Send, so nothing here is marked as sent or delivered.</Notice></div>
      {!rows.length ? <EmptyState title="No reminders yet" body="Use the WhatsApp reminder button on an overdue or due invoice." /> : (
        <Card pad={false}>
          <table className="dd-table">
            <thead><tr><th>When</th><th>Student</th><th>Invoice</th><th>Type</th><th className="r">Balance then</th><th>Result</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="" className="num">{fmtDateTime(r.at)}</td>
                  <td data-label="Student">{r.student}</td>
                  <td data-label="Invoice"><Link href={`/invoices/${r.invoice_id}`} className="num text-gold hover:underline">{r.number}</Link></td>
                  <td data-label="Type">{{ overdue: "Overdue", due_today: "Due today", upcoming: "Upcoming" }[r.type] ?? r.type}</td>
                  <td data-label="Balance then" className="r num">{rupees(r.balance)}</td>
                  <td data-label="Result"><Badge tone="info">WhatsApp opened</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

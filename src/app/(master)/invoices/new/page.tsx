import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { fmtDate, fmtMonth, istToday, rupees } from "@/lib/format";
import { billingPlan, type PlanStudent } from "@/lib/services/fees";
import { ActionForm, Submit } from "@/components/action-form";
import { Badge, Card, EmptyState, Input, LinkButton, Notice, PageHeader } from "@/components/ui";
import { generateAction } from "@/app/actions/fees";
import { OneInvoiceForm } from "./one-invoice-form";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Create invoices" };

const STATE: Record<PlanStudent["state"], { label: string; tone: "success" | "info" | "neutral" | "warning" }> = {
  ready: { label: "Ready to invoice", tone: "info" },
  billed: { label: "Invoice created", tone: "success" },
  no_fee: { label: "No fee set (no academy default either)", tone: "warning" },
  cancelled_before: { label: "Earlier invoice cancelled", tone: "neutral" },
};

export default async function NewInvoices({ searchParams }: PageProps<"/invoices/new">) {
  await requireMaster();
  const sp = await searchParams;
  const month = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : istToday().slice(0, 7);
  const only = typeof sp.student === "string" ? sp.student : "";
  const all = await billingPlan(month);
  const plan = all.filter((p) => !only || p.student_id === only);
  const ready = plan.filter((p) => p.state === "ready");

  return (
    <>
      <PageHeader title="Create invoices" description="One invoice per student per month. Choose the month, then make one invoice or all of them." back={{ href: "/invoices", label: "Invoices" }} />
      <form className="mb-5 flex flex-wrap items-end gap-2">
        {only && <input type="hidden" name="student" value={only} />}
        <label className="text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Billing month</span><Input type="month" name="month" defaultValue={month} className="w-48" /></label>
        <button className="min-h-10 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold">Show</button>
        {only && <Link href={`/invoices/new?month=${month}`} className="pb-2.5 text-xs text-gold hover:underline">Show all students</Link>}
      </form>
      {all.length > 0 && (
        <div className="mb-5">
          <Card title={`One invoice · ${fmtMonth(`${month}-01`)}`}>
            <OneInvoiceForm
              key={month + only}
              month={month}
              initial={only}
              rows={all.map((p) => ({ student_id: p.student_id, name: p.name, amount: p.amount, due_date: p.due_date, billed: p.state === "billed" }))}
            />
          </Card>
        </div>
      )}
      {plan.length === 0 ? (
        <EmptyState title="No students to invoice" body="Add students first. Students who joined after this month are not billed for it." action={<LinkButton href="/students/new">Add Student</LinkButton>} />
      ) : (
        <>
          <Card
            title={`All students · ${fmtMonth(`${month}-01`)} · ${ready.length} ready · ${rupees(ready.reduce((a, p) => a + (p.amount ?? 0), 0))}`}
            actions={ready.length > 0 && (
              <ActionForm action={generateAction} confirm={`Create ${ready.length} invoice${ready.length > 1 ? "s" : ""} for ${fmtMonth(`${month}-01`)}?`}>
                <input type="hidden" name="billing_month" value={month} />
                {only && <input type="hidden" name="student_id" value={only} />}
                <Submit>Create {ready.length} invoice{ready.length > 1 ? "s" : ""}</Submit>
              </ActionForm>
            )}
            pad={false}
          >
            <table className="dd-table">
              <thead><tr><th>Student</th><th className="r">Monthly fee</th><th>Due date</th><th>State</th><th></th></tr></thead>
              <tbody>
                {plan.map((p) => (
                  <tr key={p.student_id}>
                    <td data-label=""><Link href={`/students/${p.student_id}?tab=fees`} className="font-medium hover:text-gold">{p.name}</Link></td>
                    <td data-label="Monthly fee" className="r num">{p.amount === null ? "—" : rupees(p.amount)}</td>
                    <td data-label="Due date" className="num">{fmtDate(p.due_date)}</td>
                    <td data-label="State"><Badge tone={STATE[p.state].tone}>{STATE[p.state].label}</Badge></td>
                    <td data-label="">
                      {p.state === "no_fee" && <Link href={`/students/${p.student_id}?tab=fees`} className="text-xs text-gold hover:underline">Set fee</Link>}
                      {p.state === "cancelled_before" && (
                        <ActionForm action={generateAction} confirm="Create a replacement invoice for this student and month?">
                          <input type="hidden" name="billing_month" value={month} /><input type="hidden" name="student_id" value={p.student_id} />
                          <input type="hidden" name="replacement" value="on" />
                          <button className="text-xs font-medium text-gold hover:underline">Create replacement</button>
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="mt-4"><Notice>Creating invoices twice is safe: a student never gets two invoices for the same month.</Notice></div>
        </>
      )}
    </>
  );
}

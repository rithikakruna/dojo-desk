import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtDateTime, rupees } from "@/lib/format";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { Badge, Card, EmptyState, Input, PageHeader, Select } from "@/components/ui";
import { reversePaymentAction } from "@/app/actions/fees";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Payments" };

type P = { id: string; payment_date: string; amount: number; method: string; reference: string | null; invoice_id: string; invoice_no: string; children: string; receipt_id: string | null; receipt_no: string | null; recorded_by: string; rev_at: string | null; rev_reason: string | null; rev_by: string | null };

export default async function Payments({ searchParams }: PageProps<"/fees/payments">) {
  await requireMaster();
  const sp = await searchParams;
  const view = ["reversed", "Cash", "Direct UPI"].includes(String(sp.view)) ? String(sp.view) : "";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const db = await getDb();
  const rows = (await db.query<P>(
    `select p.id, p.payment_date::text, p.amount, p.method, p.reference, i.id invoice_id, i.number invoice_no,
            (select string_agg(distinct s.name, ', ') from payment_allocations a join invoice_items ii on ii.id=a.invoice_item_id join students s on s.id=ii.student_id where a.payment_id=p.id) children,
            r.id receipt_id, r.number receipt_no, m.name recorded_by, x.created_at rev_at, x.reason rev_reason, mx.name rev_by
     from payments p join invoices i on i.id=p.invoice_id join master_profiles m on m.id=p.recorded_by
     left join receipts r on r.payment_id=p.id left join payment_reversals x on x.payment_id=p.id left join master_profiles mx on mx.id=x.reversed_by
     where ($1 = '' or ($1 = 'reversed' and x.id is not null) or p.method = $1)
       and ($2 = '' or p.reference ilike '%'||$2||'%' or i.number ilike '%'||$2||'%' or r.number ilike '%'||$2||'%'
            or exists (select 1 from payment_allocations a join invoice_items ii on ii.id=a.invoice_item_id join students s on s.id=ii.student_id where a.payment_id=p.id and s.name ilike '%'||$2||'%'))
     order by p.payment_date desc, p.created_at desc limit 300`,
    [view, q],
  )).rows;

  return (
    <>
      <PageHeader title="Payment history" description="Every recorded payment with its receipt. Payments are never edited or deleted; a mistake is corrected by reversing it." back={{ href: "/fees", label: "Fees" }} />
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="Student, invoice, receipt or UPI transaction ID" aria-label="Search payments" className="max-w-sm" />
        <Select name="view" defaultValue={view} aria-label="Filter" className="w-44"><option value="">All payments</option><option>Cash</option><option value="Direct UPI">UPI</option><option value="reversed">Reversed</option></Select>
        <button className="min-h-10 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold">Show</button>
      </form>
      {rows.length === 0 ? <EmptyState title="No payments" body={q || view ? "Nothing matches this search." : "Recorded payments will appear here."} /> : (
        <Card pad={false}>
          <ul className="divide-y divide-line">
            {rows.map((p) => (
              <li key={p.id} className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
                  <div>
                    <div><span className="num font-medium">{rupees(p.amount)}</span> · {p.method === "Direct UPI" ? "UPI" : p.method}{p.reference && <span className="num text-muted"> · {p.reference}</span>} {p.rev_at && <Badge tone="danger">Reversed</Badge>}</div>
                    <div className="text-xs text-muted">{fmtDate(p.payment_date)} · {p.children} · invoice <Link className="num hover:text-gold" href={`/invoices/${p.invoice_id}`}>{p.invoice_no}</Link> · by {p.recorded_by}</div>
                    {p.rev_at && <div className="mt-1 text-xs text-danger">Reversed {fmtDateTime(p.rev_at)} by {p.rev_by}: {p.rev_reason}</div>}
                  </div>
                  {p.receipt_id && <a className="num text-sm text-gold hover:underline" href={`/api/receipts/${p.receipt_id}/pdf`} target="_blank">Receipt {p.receipt_no}</a>}
                </div>
                {!p.rev_at && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-faint hover:text-danger">Reverse this payment</summary>
                    <ActionForm action={reversePaymentAction} confirm={`Reverse ${rupees(p.amount)}? The amount becomes due again. This cannot be undone.`} className="mt-2 flex flex-wrap items-start gap-2">
                      <input type="hidden" name="payment_id" value={p.id} />
                      <div className="min-w-56 flex-1"><Input name="reason" required placeholder="Reason, e.g. entered twice" aria-label="Reason" /><FieldError name="reason" /></div>
                      <Submit variant="danger">Reverse</Submit>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

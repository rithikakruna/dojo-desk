import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, istToday } from "@/lib/format";
import { signedUrl } from "@/lib/storage";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { Badge, BeltChip, Card, EmptyState, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { addStandardBeltsAction, saveBeltAction, saveGradingAction } from "@/app/actions/classes";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Belts & Grading" };

type Rec = { id: string; student_id: string; student: string; exam_date: string; from_belt: string | null; to_belt: string | null; to_belt_id: string | null; result: string | null; certificate_ref: string | null; certificate_path: string | null; eligibility_notes: string | null };

export default async function Grading({ searchParams }: PageProps<"/grading">) {
  await requireMaster();
  const sp = await searchParams;
  const preset = typeof sp.student === "string" ? sp.student : "";
  const db = await getDb();
  const today = istToday();
  const belts = (await db.query<{ id: string; name: string; sort_order: number; holders: number }>(
    "select b.id, b.name, b.sort_order, count(s.id) filter (where s.status='Active')::int holders from belt_levels b left join students s on s.current_belt_id=b.id group by b.id order by b.sort_order",
  )).rows;
  const students = (await db.query<{ id: string; name: string; belt: string | null }>("select s.id, s.name, b.name belt from students s left join belt_levels b on b.id=s.current_belt_id where s.status <> 'Inactive' order by s.name")).rows;
  const recs = (await db.query<Rec>(
    `select g.id, g.student_id, s.name student, g.exam_date, fb.name from_belt, tb.name to_belt, g.to_belt_id, g.result, g.certificate_ref, g.certificate_path, g.eligibility_notes
     from grading_records g join students s on s.id=g.student_id left join belt_levels fb on fb.id=g.from_belt_id left join belt_levels tb on tb.id=g.to_belt_id
     order by g.exam_date desc limit 200`,
  )).rows;
  const upcoming = recs.filter((r) => !r.result && r.exam_date >= today).reverse();
  const awaiting = recs.filter((r) => !r.result && r.exam_date < today);
  const done = recs.filter((r) => r.result);

  return (
    <>
      <PageHeader title="Belts & Grading" description="Belt levels, exam schedule and results. A passed result updates the student's current belt." />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {awaiting.length > 0 && (
            <Card title={`Results to record (${awaiting.length})`} pad={false}>
              <ul className="divide-y divide-line">
                {awaiting.map((r) => (
                  <li key={r.id} className="p-4">
                    <div className="mb-2 text-sm"><Link className="hover:text-gold" href={`/students/${r.student_id}`}>{r.student}</Link> <span className="text-muted">· exam {fmtDate(r.exam_date)} · for</span> <BeltChip name={r.to_belt} /></div>
                    <ActionForm action={saveGradingAction.bind(null, r.id)} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="student_id" value={r.student_id} />
                      <input type="hidden" name="exam_date" value={r.exam_date} />
                      <input type="hidden" name="to_belt_id" value={r.to_belt_id ?? ""} />
                      <input type="hidden" name="certificate_ref" value={r.certificate_ref ?? ""} />
                      <input type="hidden" name="eligibility_notes" value={r.eligibility_notes ?? ""} />
                      <Select name="result" required aria-label="Result" className="w-40"><option value="">Result</option><option>Passed</option><option>Not passed</option></Select>
                      <Submit variant="secondary">Save result</Submit>
                      <FieldError name="result" /><FieldError name="to_belt_id" />
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Upcoming exams" pad={false}>
            {upcoming.length ? (
              <table className="dd-table"><thead><tr><th>Student</th><th>Exam date</th><th>Belt</th></tr></thead>
                <tbody>{upcoming.map((r) => <tr key={r.id}><td data-label=""><Link className="hover:text-gold" href={`/students/${r.student_id}`}>{r.student}</Link></td><td data-label="Exam date" className="num">{fmtDate(r.exam_date)}</td><td data-label="Belt"><BeltChip name={r.from_belt} /> → <BeltChip name={r.to_belt} /></td></tr>)}</tbody>
              </table>
            ) : <div className="p-4"><EmptyState title="No upcoming exams" body="Schedule one with the form on this page." /></div>}
          </Card>
          <Card title="Results" pad={false}>
            {done.length ? (
              <table className="dd-table"><thead><tr><th>Student</th><th>Date</th><th>Belt</th><th>Result</th><th>Certificate</th></tr></thead>
                <tbody>{done.map((r) => (
                  <tr key={r.id}>
                    <td data-label=""><Link className="hover:text-gold" href={`/students/${r.student_id}`}>{r.student}</Link></td>
                    <td data-label="Date" className="num text-muted">{fmtDate(r.exam_date)}</td>
                    <td data-label="Belt"><BeltChip name={r.from_belt} /> → <BeltChip name={r.to_belt} /></td>
                    <td data-label="Result"><Badge tone={r.result === "Passed" ? "success" : "warning"}>{r.result}</Badge></td>
                    <td data-label="Certificate">{r.certificate_path ? <a className="text-gold hover:underline" href={signedUrl(r.certificate_path)}>{r.certificate_ref || "View"}</a> : r.certificate_ref ?? "—"}</td>
                  </tr>))}</tbody>
              </table>
            ) : <div className="p-4"><EmptyState title="No results yet" /></div>}
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Add grading record">
            {belts.length === 0 ? <p className="text-sm text-muted">Add belt levels first.</p> : (
              <ActionForm action={saveGradingAction.bind(null, null)} resetOnSuccess className="space-y-3">
                <Field label="Student" required><Select name="student_id" required defaultValue={preset}><option value="">Choose</option>{students.map((s) => <option key={s.id} value={s.id}>{s.name}{s.belt ? ` · ${s.belt}` : ""}</option>)}</Select><FieldError name="student_id" /></Field>
                <Field label="Belt being tested for"><Select name="to_belt_id"><option value="">—</option>{belts.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select><FieldError name="to_belt_id" /></Field>
                <Field label="Exam date" required><Input type="date" name="exam_date" required defaultValue={today} /><FieldError name="exam_date" /></Field>
                <Field label="Result" hint="Leave empty for an upcoming exam."><Select name="result"><option value="">Not yet</option><option>Passed</option><option>Not passed</option></Select><FieldError name="result" /></Field>
                <Field label="Certificate number"><Input name="certificate_ref" /></Field>
                <Field label="Certificate file" hint="PDF, JPG or PNG, up to 5 MB."><Input type="file" name="certificate" accept="application/pdf,image/jpeg,image/png" /><FieldError name="certificate" /></Field>
                <Field label="Eligibility notes"><Textarea name="eligibility_notes" rows={2} /></Field>
                <Submit>Save record</Submit>
              </ActionForm>
            )}
          </Card>
          <Card title="Belt levels" pad={false}>
            {belts.length ? (
              <ul className="divide-y divide-line">
                {belts.map((b) => (
                  <li key={b.id} className="px-4 py-2">
                    <ActionForm action={saveBeltAction.bind(null, b.id)}>
                      <div className="flex items-center gap-2">
                        <Input name="sort_order" type="number" defaultValue={b.sort_order} aria-label="Order" className="w-16 shrink-0" />
                        <Input name="name" defaultValue={b.name} aria-label="Belt name" className="min-w-0 flex-1" />
                        <span className="w-10 text-right text-xs text-faint" title="Active students holding this belt">{b.holders}</span>
                        <Submit variant="secondary">Save</Submit>
                      </div>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="p-4">
                <ActionForm action={addStandardBeltsAction}><Submit variant="secondary">Add a starter set of belts</Submit></ActionForm>
              </div>
            )}
            <div className="border-t border-line p-4">
              <ActionForm action={saveBeltAction.bind(null, null)} resetOnSuccess>
                <div className="flex items-end gap-2">
                  <Field label="Order" className="w-16 shrink-0"><Input name="sort_order" type="number" required defaultValue={(belts.at(-1)?.sort_order ?? 0) + 10} /></Field>
                  <Field label="New belt" className="min-w-0 flex-1"><Input name="name" required /></Field>
                  <Submit variant="secondary">Add</Submit>
                </div>
                <FieldError name="name" />
              </ActionForm>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

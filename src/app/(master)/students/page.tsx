import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getSettings } from "@/lib/services/settings";
import { rupees } from "@/lib/format";
import { BeltChip, EmptyState, Input, LinkButton, PageHeader, Select } from "@/components/ui";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Students" };

export default async function Students({ searchParams }: PageProps<"/students">) {
  await requireMaster();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const belt = typeof sp.belt === "string" ? sp.belt : "";
  const db = await getDb();
  const defaultFee = (await getSettings()).default_fee;
  const belts = (await db.query<{ id: string; name: string }>("select id, name from belt_levels order by sort_order")).rows;
  const total = (await db.query<{ n: number }>("select count(*)::int n from students where status <> 'Inactive'")).rows[0].n;
  const rows = (await db.query<{ id: string; name: string; admission_no: string; belt: string | null; fee: number | null; balance: number }>(
    `select s.id, s.name, s.admission_no, bl.name belt,
            (select amount from student_fee_settings sf join fee_categories c on c.id=sf.category_id where sf.student_id=s.id and c.type='Monthly Tuition' order by effective_from desc, sf.created_at desc limit 1)::int fee,
            coalesce((select sum(lb.balance) from line_balances lb where lb.student_id=s.id), 0)::int balance
     from students s
     left join belt_levels bl on bl.id = s.current_belt_id
     where s.status <> 'Inactive'
       and ($1 = '' or s.name ilike '%' || $1 || '%' or s.admission_no ilike '%' || $1 || '%')
       and ($2 = '' or s.current_belt_id::text = $2)
     order by s.name limit 500`,
    [q, belt],
  )).rows;

  return (
    <>
      <PageHeader title="Students" description={`${total} student${total === 1 ? "" : "s"}`} actions={<LinkButton href="/students/new" variant="primary">Add Student</LinkButton>} />
      <form className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-[1fr_180px_auto]" role="search">
        <Input name="q" defaultValue={q} placeholder="Search by student name or number" aria-label="Search students" className="col-span-2 md:col-span-1" />
        <Select name="belt" defaultValue={belt} aria-label="Filter by belt">
          <option value="">All belts</option>
          {belts.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <button className="col-span-2 min-h-10 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold md:col-span-1">Apply</button>
      </form>
      {total === 0 ? (
        <EmptyState title="No students yet" body="Add your first student. Only name and belt are needed." action={<LinkButton href="/students/new" variant="primary">Add Student</LinkButton>} />
      ) : rows.length === 0 ? (
        <EmptyState title="No students found" body="Try a different search or filter." action={<LinkButton href="/students">Clear filters</LinkButton>} />
      ) : (
        <div className="shadow-card rounded-xl border border-line bg-surface md:px-1">
          <table className="dd-table">
            <thead>
              <tr><th>Student</th><th>No.</th><th>Belt</th><th className="r">Monthly fee</th><th className="r">Outstanding</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label=""><Link href={`/students/${r.id}`} className="font-medium text-ink hover:text-gold">{r.name}</Link></td>
                  <td data-label="No." className="num text-muted">{r.admission_no}</td>
                  <td data-label="Belt"><BeltChip name={r.belt} /></td>
                  <td data-label="Monthly fee" className="r num">{r.fee !== null ? rupees(r.fee) : defaultFee !== null ? <span className="text-muted">{rupees(defaultFee)} (default)</span> : <span className="text-faint">Not set</span>}</td>
                  <td data-label="Outstanding" className={`r num ${r.balance ? "font-medium text-danger" : "text-muted"}`}>{rupees(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

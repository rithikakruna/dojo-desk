import { notFound } from "next/navigation";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { updateStudentAction } from "@/app/actions/students";
import { StudentForm } from "../../student-form";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Edit student" };

export default async function EditStudent({ params }: PageProps<"/students/[id]/edit">) {
  await requireMaster();
  const { id } = await params;
  const db = await getDb();
  const s = (await db.query<Record<string, string | number | boolean | null>>(
    `select s.id, s.name, s.due_day, s.current_belt_id,
            (select amount from student_fee_settings sf join fee_categories c on c.id=sf.category_id where sf.student_id=s.id and c.type='Monthly Tuition' order by effective_from desc, sf.created_at desc limit 1) monthly_fee,
            g.name parent_name, substring(g.mobile from 4) contact_mobile
     from students s
     left join lateral (select g.name, g.mobile from guardian_student_links l join guardians g on g.id=l.guardian_id where l.student_id=s.id and l.revoked_at is null order by l.created_at limit 1) g on true
     where s.id::text = $1 and s.status <> 'Inactive'`,
    [id],
  )).rows[0];
  if (!s) notFound();
  return (
    <>
      <PageHeader title={`Edit ${s.name}`} back={{ href: `/students/${id}`, label: "Student" }} />
      <StudentForm action={updateStudentAction.bind(null, id)} student={s} />
    </>
  );
}

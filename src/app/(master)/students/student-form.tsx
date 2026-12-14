import { getDb } from "@/lib/db";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { Card, Field, Input, Select, Notice, LinkButton } from "@/components/ui";
import type { ActionResult } from "@/lib/action";

type Student = Record<string, string | number | boolean | null>;

/** Add and edit: student name and belt only. Fee and WhatsApp contact are set on the student's page. */
export async function StudentForm({ action, student }: { action: (fd: FormData) => Promise<ActionResult>; student?: Student }) {
  const db = await getDb();
  const belts = (await db.query<{ id: string; name: string }>("select id, name from belt_levels order by sort_order")).rows;
  const v = (k: string) => (student?.[k] ?? "") as string;

  if (!belts.length) return <Notice tone="warning">Add the belt levels first — every student needs a belt. <LinkButton href="/grading" className="ml-2">Set up belts</LinkButton></Notice>;
  return (
    <ActionForm action={action} className="space-y-5">
      <Card title="Student">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Student name" required><Input name="name" defaultValue={v("name")} required autoComplete="off" /><FieldError name="name" /></Field>
          <Field label="Belt" required>
            <Select name="current_belt_id" defaultValue={v("current_belt_id")} required>
              <option value="">Choose a belt</option>
              {belts.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
            <FieldError name="current_belt_id" />
          </Field>
        </div>
      </Card>
      <div className="flex gap-2"><Submit>Save student</Submit><LinkButton href={student ? `/students/${student.id}` : "/students"} variant="ghost">Cancel</LinkButton></div>
    </ActionForm>
  );
}

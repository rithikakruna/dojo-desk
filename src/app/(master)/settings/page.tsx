import fs from "node:fs";
import path from "node:path";
import { requireMaster } from "@/lib/session";
import { getSettings } from "@/lib/services/settings";
import { getDb } from "@/lib/db";
import { ActionForm, Submit, FieldError } from "@/components/action-form";
import { Card, DL, Field, Input, LinkButton, PageHeader, Select, Textarea } from "@/components/ui";
import { addCategoryAction, saveAcademyAction, saveFeeDefaultsAction } from "@/app/actions/settings";
import { signedUrl } from "@/lib/storage";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireMaster();
  const s = await getSettings();
  const db = await getDb();
  const cats = (await db.query<{ id: string; name: string; type: string }>("select id, name, type from fee_categories order by created_at")).rows;
  const backups = fs.existsSync(path.join(process.cwd(), "backups")) ? fs.readdirSync(path.join(process.cwd(), "backups")).filter((f) => f.endsWith(".tar.gz")).sort() : [];

  return (
    <>
      <PageHeader
        title="Settings"
        description="Academy details printed on invoices and receipts, fee defaults, your profile and security, and backups."
        actions={<><LinkButton href="/settings/security" variant="primary">Profile and security</LinkButton><LinkButton href="/grading">Belts &amp; grading</LinkButton><LinkButton href="/settings/audit">Audit history</LinkButton></>}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Academy">
          <ActionForm action={saveAcademyAction} className="space-y-4">
            <Field label="Academy name" hint="Shown on every invoice, receipt and WhatsApp reminder." required>
              <Input name="display_name" defaultValue={s.display_name} required />
              <FieldError name="display_name" />
            </Field>
            <Field label="Address">
              <Textarea name="address" defaultValue={s.address ?? ""} />
            </Field>
            <Field label="Contact (phone or email shown on invoices and receipts)">
              <Input name="contact" defaultValue={s.contact ?? ""} />
            </Field>
            <Field label="Logo" hint="PNG, JPG or WEBP, up to 1 MB.">
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- private file behind a short-lived signed link; the image optimizer would cache it */}
                {s.logo_path && <img src={signedUrl(s.logo_path)} alt="Current logo" className="h-10 w-10 rounded-md border border-line object-contain" />}
                <Input type="file" name="logo" accept="image/png,image/jpeg,image/webp" className="py-2" />
              </div>
            </Field>
            <DL items={[["Currency", "Indian Rupee (₹)"], ["Time zone", "India (Asia/Kolkata)"]]} />
            <Submit>Save academy</Submit>
          </ActionForm>
        </Card>

        <div className="space-y-5">
          <Card title="Fee defaults and payment methods">
            <ActionForm action={saveFeeDefaultsAction} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Default monthly fee (₹)" hint="Used for students without a fee of their own. Leave empty for none.">
                  <Input name="default_fee" inputMode="decimal" defaultValue={s.default_fee != null ? String(s.default_fee / 100) : ""} />
                  <FieldError name="default_fee" />
                </Field>
                <Field label="Default due day (1–31)" hint="Given to new students; each student's can be changed.">
                  <Input type="number" name="default_due_day" min={1} max={31} defaultValue={s.default_due_day} required />
                  <FieldError name="default_due_day" />
                </Field>
              </div>
              <Field label="Other payment methods" hint="Cash and UPI are always available. One per line, e.g. Bank transfer.">
                <Textarea name="payment_methods" defaultValue={s.payment_methods.join("\n")} rows={3} />
                <FieldError name="payment_methods" />
              </Field>
              <Submit>Save fee settings</Submit>
            </ActionForm>
          </Card>
          <Card title="How fees work">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
              <li>Each student can have their own monthly fee and due day (on the student&apos;s Fees tab); otherwise the defaults above are used.</li>
              <li>Make one invoice or the whole month&apos;s from <b className="text-ink">Invoices → Create invoices</b>. You can change the amount and due date of a single invoice.</li>
              <li>An invoice is <b className="text-ink">Paid</b> only when the full amount is received, <b className="text-ink">Partially Paid</b> when part is received, <b className="text-ink">Overdue</b> when nothing is received by the due date, and <b className="text-ink">Unpaid</b> before that.</li>
              <li>Reminders open WhatsApp with the message ready. You press Send in WhatsApp; the app does not send messages by itself.</li>
            </ul>
          </Card>

          <Card title="Fee categories" pad={false}>
            <ul className="divide-y divide-line">
              {cats.map((c) => (
                <li key={c.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span>{c.name}</span>
                  <span className="text-xs text-faint">{c.type}</span>
                </li>
              ))}
            </ul>
            <div className="border-t border-line p-4">
              <ActionForm action={addCategoryAction} resetOnSuccess className="flex flex-wrap items-end gap-2">
                <Field label="New category" className="min-w-40 flex-1">
                  <Input name="name" required />
                </Field>
                <Field label="Type">
                  <Select name="type" defaultValue="Other">
                    {["Monthly Tuition", "Grading/Examination", "Uniform", "Equipment", "Other"].map((t) => <option key={t}>{t}</option>)}
                  </Select>
                </Field>
                <Submit variant="secondary">Add</Submit>
              </ActionForm>
            </div>
          </Card>
        </div>

        <Card title="Data export and backup" className="lg:col-span-2">
          <a href="/api/export" className="inline-flex min-h-10 items-center rounded-lg border border-line-strong bg-elevated px-4 text-sm font-medium hover:border-gold">Download all data (Excel)</a>
          <p className="mt-4 text-sm text-muted">
            Backups: {backups.length ? `${backups.length} local backup file(s); latest ${backups.at(-1)}.` : "no local backup has been made yet."} Run{" "}
            <code className="rounded bg-surface-2 px-1">npm run backup</code> to make one, and <code className="rounded bg-surface-2 px-1">npm run backup -- --verify</code> to test a restore.
            Steps are in docs/BACKUP-AND-RESTORE.md.
          </p>
        </Card>
      </div>
    </>
  );
}

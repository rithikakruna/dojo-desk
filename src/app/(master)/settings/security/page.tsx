import { requireMaster } from "@/lib/session";
import { securityState } from "@/lib/services/auth";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { PasswordInput } from "@/components/password-input";
import { Card, DL, Field, Input, Notice, PageHeader } from "@/components/ui";
import * as act from "@/app/actions/auth";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Profile and security" };

export default async function SecurityPage({ searchParams }: PageProps<"/settings/security">) {
  const me = await requireMaster({ passwordChangePage: true });
  const sp = await searchParams;
  const s = await securityState(me.id);

  return (
    <>
      <PageHeader title="Profile and security" description="Your sign-in email, password and signed-in devices." back={{ href: "/settings", label: "Settings" }} />
      {(s.mustChange || sp.change) && (
        <div className="mb-4">
          <Notice tone="warning">Please choose a new password before using DOJO DESK. The current one was set during setup.</Notice>
        </div>
      )}
      {sp.changed && (
        <div className="mb-4">
          <Notice tone="success">Password changed. Other devices were signed out.</Notice>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Change password">
          <ActionForm action={act.changePasswordAction} className="space-y-4" resetOnSuccess>
            <Field label="Current password" required>
              <PasswordInput name="current_password" autoComplete="current-password" required />
              <FieldError name="current_password" />
            </Field>
            <Field label="New password" hint="At least 12 characters." required>
              <PasswordInput name="new_password" autoComplete="new-password" minLength={12} required />
              <FieldError name="new_password" />
            </Field>
            <Field label="Type the new password again" required>
              <PasswordInput name="confirm_password" autoComplete="new-password" required />
              <FieldError name="confirm_password" />
            </Field>
            <Submit>Change password</Submit>
          </ActionForm>
        </Card>

        {!s.mustChange && (
          <Card title="Admin profile">
            <ActionForm action={act.updateProfileAction} className="space-y-4">
              <Field label="Name" required>
                <Input name="name" defaultValue={me.name} required />
                <FieldError name="name" />
              </Field>
              <Field label="Sign-in email" required>
                <Input name="email" type="email" defaultValue={s.email} required />
                <FieldError name="email" />
              </Field>
              <Field label="Current password" hint="Needed only when you change the email.">
                <PasswordInput name="current_password" autoComplete="current-password" />
                <FieldError name="current_password" />
              </Field>
              <Submit>Save profile</Submit>
            </ActionForm>
          </Card>
        )}

        {!s.mustChange && (
          <Card title="Signed-in devices">
            <DL items={[["Open sessions", s.openSessions], ["Session length", "12 hours, then sign in again"]]} />
            <ActionForm action={act.signOutOthersAction} className="mt-4">
              <Submit variant="secondary">Sign out every other device</Submit>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}

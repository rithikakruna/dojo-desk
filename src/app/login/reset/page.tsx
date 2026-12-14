import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { PasswordInput } from "@/components/password-input";
import { Field, Input, Logo } from "@/components/ui";
import { requestResetAction, resetPasswordAction } from "@/app/actions/auth";

export const metadata: Metadata = { title: "Reset password" };

/** Without a token: ask for the admin email. With the token from the emailed link: choose the new password. */
async function ResetForm({ searchParams }: { searchParams: PageProps<"/login/reset">["searchParams"] }) {
  const token = (await searchParams).token;
  if (typeof token === "string" && token)
    return (
      <ActionForm action={resetPasswordAction} className="space-y-4">
        <input type="hidden" name="token" value={token} />
        <Field label="New password" hint="At least 12 characters." required>
          <PasswordInput name="new_password" autoComplete="new-password" minLength={12} required />
          <FieldError name="new_password" />
        </Field>
        <Field label="Type the new password again" required>
          <PasswordInput name="confirm_password" autoComplete="new-password" required />
          <FieldError name="confirm_password" />
        </Field>
        <Submit className="w-full">Change password</Submit>
      </ActionForm>
    );
  return (
    <ActionForm action={requestResetAction} className="space-y-4" resetOnSuccess>
      <p className="text-sm text-muted">Enter the academy admin email. We will send a link to choose a new password.</p>
      <Field label="Academy admin email" required>
        <Input name="email" type="email" autoComplete="username" required />
      </Field>
      <Submit className="w-full">Send reset link</Submit>
    </ActionForm>
  );
}

export default function ResetPage({ searchParams }: PageProps<"/login/reset">) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo />
          <p className="mt-6 text-lg font-semibold tracking-tight">Reset your password</p>
        </div>
        <div className="shadow-card rounded-2xl border border-line bg-surface p-6">
          <Suspense>
            <ResetForm searchParams={searchParams} />
          </Suspense>
        </div>
        <p className="mt-6 text-center text-sm">
          <Link href="/login" className="text-gold-strong underline-offset-2 hover:underline">
            Back to sign-in
          </Link>
        </p>
      </div>
    </div>
  );
}

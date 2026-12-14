import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, Submit } from "@/components/action-form";
import { PasswordInput } from "@/components/password-input";
import { Field, Input, Logo, Notice } from "@/components/ui";
import { masterSignIn } from "@/app/actions/auth";
import { currentMaster } from "@/lib/session";

export const metadata: Metadata = { title: "Admin sign-in" };

/** Already signed in: go straight to the dashboard. */
async function SignedInRedirect() {
  if (await currentMaster()) redirect("/");
  return null;
}

async function Notes({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  if (sp.expired) return <Notice tone="warning">Your session ended. Please sign in again.</Notice>;
  if (sp.reset) return <Notice tone="success">Password changed. Sign in with your new password.</Notice>;
  return null;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <Suspense>
        <SignedInRedirect />
      </Suspense>
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo />
          <p className="mt-6 text-lg font-semibold tracking-tight">Admin sign-in</p>
          <p className="mt-1 text-sm text-muted">Only the academy administrator can sign in.</p>
        </div>
        <div className="shadow-card space-y-4 rounded-2xl border border-line bg-surface p-6">
          <Suspense>
            <Notes searchParams={searchParams} />
          </Suspense>
          <ActionForm action={masterSignIn} className="space-y-4">
            <Field label="Academy admin email" required>
              <Input name="email" type="email" autoComplete="username" required />
            </Field>
            <Field label="Password" required>
              <PasswordInput name="password" autoComplete="current-password" required />
            </Field>
            <Submit className="w-full">Sign in</Submit>
          </ActionForm>
          <p className="text-center text-sm">
            <Link href="/login/reset" className="text-gold-strong underline-offset-2 hover:underline">
              Forgot password?
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

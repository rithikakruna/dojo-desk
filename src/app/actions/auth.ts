"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { act, str } from "@/lib/action";
import * as A from "@/lib/services/auth";
import { mailReady } from "@/lib/mail";
import { clientIp, COOKIE, requireMaster, setSessionCookie } from "@/lib/session";

const raw = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function masterSignIn(fd: FormData) {
  return act(async () => {
    const s = await A.signInMaster(str(fd, "email"), raw(fd, "password"), await clientIp());
    await setSessionCookie(s.token, s.maxAge);
    return { message: "Signed in", redirect: "/" };
  });
}

export async function requestResetAction(fd: FormData) {
  return act(async () => {
    await A.requestPasswordReset(str(fd, "email"), await clientIp());
    return {
      message: mailReady()
        ? "If that is the admin email, a reset link is on its way. It works once, for 30 minutes."
        : "If that is the admin email, a reset link was made. Email sending is not set up yet, so the link is printed in the terminal window that runs the app.",
    };
  });
}

export async function resetPasswordAction(fd: FormData) {
  return act(async () => {
    await A.resetPasswordWithToken(str(fd, "token"), raw(fd, "new_password"), raw(fd, "confirm_password"), await clientIp());
    return { message: "Password changed. Sign in with the new password.", redirect: "/login?reset=1" };
  });
}

export async function signOut() {
  const jar = await cookies();
  await A.revokeToken(jar.get(COOKIE)?.value);
  jar.delete(COOKIE);
  redirect("/login");
}

export async function changePasswordAction(fd: FormData) {
  const me = await requireMaster({ passwordChangePage: true });
  return act(async () => {
    await A.changePassword(me.id, me.sessionId, raw(fd, "current_password"), raw(fd, "new_password"), raw(fd, "confirm_password"));
    return { message: "Password changed. Other devices were signed out.", redirect: "/settings/security?changed=1" };
  });
}

export async function updateProfileAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await A.updateProfile(me.id, str(fd, "name"), str(fd, "email"), raw(fd, "current_password"));
    return { message: "Profile saved" };
  });
}

export async function signOutOthersAction() {
  const me = await requireMaster();
  return act(async () => {
    await A.signOutOtherSessions(me.id, me.sessionId);
    return { message: "Signed out on every other device." };
  });
}

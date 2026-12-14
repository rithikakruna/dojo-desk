import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { Icon } from "@/components/master-nav";
import { NAV, MORE_NAV } from "@/components/nav-items";
import { PageHeader } from "@/components/ui";
import { signOut } from "@/app/actions/auth";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export default async function More() {
  await requireMaster();
  return (
    <>
      <PageHeader title="More" />
      <nav className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {NAV.filter((i) => !["/", "/students", "/attendance", "/fees"].includes(i.href)).concat(MORE_NAV).map((i) => (
          <Link key={i.href} href={i.href} className="flex min-h-14 items-center gap-3 px-4 text-sm hover:bg-surface-2">
            <Icon name={i.icon} className="text-gold" />
            {i.label}
          </Link>
        ))}
      </nav>
      <form action={signOut} className="mt-6">
        <button className="w-full rounded-xl border border-line bg-surface px-4 py-3.5 text-left text-sm text-muted hover:text-ink">Log out</button>
      </form>
    </>
  );
}

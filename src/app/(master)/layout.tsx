import { Suspense } from "react";
import { BottomBar, Icon, Sidebar, TopBar } from "@/components/master-nav";
import { signOut } from "@/app/actions/auth";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";

// Every signed-in screen depends on the session, so navigations wait for the server (shown with a loading placeholder).
export const instant = false;

function SignOut({ compact }: { compact?: boolean }) {
  return (
    <form action={signOut}>
      <button className={compact ? "flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-muted hover:text-ink" : "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium text-muted hover:bg-surface-2 hover:text-ink"}>
        <Icon name="logout" />
        {compact ? <span className="sr-only">Log out</span> : "Log out"}
      </button>
    </form>
  );
}

async function Top() {
  // The bar is shown on the password-change page too; each page enforces the change itself.
  const me = await requireMaster({ passwordChangePage: true });
  const db = await getDb();
  const alerts = (await db.query<{ n: number }>(
    "select count(*)::int n from invoice_summaries where cancelled_at is null and balance > 0 and due_date <= ist_today()",
  )).rows[0].n;
  return <TopBar name={me.name} alerts={alerts} signOut={<SignOut compact />} />;
}

export default function MasterLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh">
      <Sidebar signOut={<SignOut />} />
      <div className="min-w-0 flex-1">
        <Suspense fallback={<div className="h-16 border-b border-line bg-bg" />}>
          <Top />
        </Suspense>
        <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 md:px-8 md:pt-8 md:pb-16">
          {children}
        </main>
      </div>
      <BottomBar />
    </div>
  );
}

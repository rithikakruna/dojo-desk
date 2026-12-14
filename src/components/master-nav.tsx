"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx, Logo } from "./ui";

import { NAV, MORE_NAV, MOBILE, type IconName, type Item } from "./nav-items";

const ICONS: Record<IconName, string> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  users: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M22 19v-1a4 4 0 0 0-3-3.9M16 3.1a3.5 3.5 0 0 1 0 6.8",
  check: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  wallet: "M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2M16 14.5h.01",
  layers: "m12 3 9 5-9 5-9-5zM3 13l9 5 9-5",
  belt: "M2 10h20v4H2zM10 8l2 2 2-2M10 16l2-2 2 2M11 14l-2 6M13 14l2 6",
  calendar: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M9 2v4M15 2v4",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  doc: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6",
  logout: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M21 21l-4.3-4.3",
};

export function Icon({ name, className }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cx("h-[18px] w-[18px] shrink-0", className)} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
}

function NavLink({ i, path }: { i: Item; path: string }) {
  const a = isActive(path, i.href);
  return (
    <Link
      href={i.href}
      aria-current={a ? "page" : undefined}
      className={cx("flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors", a ? "bg-gold-soft text-gold-strong" : "text-muted hover:bg-surface-2 hover:text-ink")}
    >
      <Icon name={i.icon} className={a ? "text-gold" : ""} />
      {i.label}
    </Link>
  );
}

export function Sidebar({ signOut }: { signOut: React.ReactNode }) {
  const path = usePathname();
  return (
    <aside className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-sidebar md:flex">
      <div className="flex h-16 items-center px-5">
        <Link href="/" aria-label="DOJO DESK home">
          <Logo />
        </Link>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pt-2" aria-label="Main">
        {NAV.map((i) => <NavLink key={i.href} i={i} path={path} />)}
        <p className="px-3 pt-5 pb-1 text-[11px] font-semibold tracking-wide text-faint uppercase">More</p>
        {MORE_NAV.map((i) => <NavLink key={i.href} i={i} path={path} />)}
      </nav>
      <div className="border-t border-line p-3">{signOut}</div>
    </aside>
  );
}

/** Top navigation bar: current section, quick actions and the signed-in administrator. */
/** Page title, student search, fee alerts (overdue + due today), the admin's profile and log out. */
export function TopBar({ name, alerts, signOut }: { name: string; alerts: number; signOut: React.ReactNode }) {
  const path = usePathname();
  const cur = [...NAV, ...MORE_NAV].filter((i) => isActive(path, i.href)).at(-1);
  return (
    <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-line bg-bg/85 px-4 backdrop-blur md:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <Link href="/" aria-label="DOJO DESK home" className="md:hidden">
          <Logo compact />
        </Link>
        <span className="truncate text-sm font-semibold text-ink">{cur?.label ?? "DOJO DESK"}</span>
      </div>
      <div className="flex items-center gap-1.5 sm:gap-2">
        <form action="/students" role="search" className="relative hidden md:block">
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
          <input
            name="q"
            type="search"
            placeholder="Search students"
            aria-label="Search students by name"
            className="h-9 w-44 rounded-lg border border-line-strong bg-surface pr-3 pl-8 text-sm text-ink placeholder:text-faint focus:border-gold focus:outline-none lg:w-56"
          />
        </form>
        <Link href="/students/new" className="hidden min-h-9 items-center rounded-lg border border-line-strong px-3 text-sm font-medium text-ink hover:border-gold hover:text-gold-strong lg:inline-flex">+ Student</Link>
        <Link href="/fees/record" className="hidden min-h-9 items-center rounded-lg bg-gold px-3 text-sm font-medium text-on-gold hover:bg-gold-strong sm:inline-flex">Record payment</Link>
        <Link
          href="/reminders"
          aria-label={alerts ? `${alerts} fee alert${alerts === 1 ? "" : "s"}: overdue or due today` : "No fee alerts"}
          className="relative flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
        >
          <Icon name="bell" />
          {alerts > 0 && (
            <span className="num absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 font-semibold text-bg">{alerts > 99 ? "99+" : alerts}</span>
          )}
        </Link>
        <Link href="/settings/security" className="flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-surface-2" aria-label={`Profile: ${name}`}>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold-soft text-xs font-semibold text-gold-strong" aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
          <span className="hidden pr-1 text-sm text-muted lg:inline">{name}</span>
        </Link>
        {signOut}
      </div>
    </header>
  );
}

export function BottomBar() {
  const path = usePathname();
  const inMore = !MOBILE.slice(0, 4).some((i) => isActive(path, i.href));
  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Main">
      {MOBILE.map((i) => {
        const a = i.href === "/more" ? inMore : isActive(path, i.href);
        return (
          <Link key={i.href} href={i.href} aria-current={a ? "page" : undefined} className={cx("flex min-h-14 flex-col items-center justify-center gap-1 text-[11px]", a ? "text-gold" : "text-muted")}>
            <Icon name={i.icon} />
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

// Navigation lists, in a plain module so both server pages and the client sidebar can read them.
export type IconName = "home" | "users" | "check" | "wallet" | "layers" | "belt" | "calendar" | "chart" | "bell" | "gear" | "more" | "doc" | "logout" | "search";
export type Item = { href: string; label: string; icon: IconName };
export const NAV: Item[] = [
  { href: "/", label: "Dashboard", icon: "home" },
  { href: "/students", label: "Students", icon: "users" },
  { href: "/attendance", label: "Attendance", icon: "check" },
  { href: "/fees", label: "Fees", icon: "wallet" },
  { href: "/invoices", label: "Invoices", icon: "doc" },
  { href: "/reminders", label: "Reminders", icon: "bell" },
  { href: "/reports", label: "Reports", icon: "chart" },
  { href: "/settings", label: "Settings", icon: "gear" },
];
/** Existing features kept reachable from the sidebar's second group. */
export const MORE_NAV: Item[] = [
  { href: "/grading", label: "Belts & Grading", icon: "belt" },
  { href: "/calendar", label: "Calendar", icon: "calendar" },
];
export const MOBILE: Item[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/students", label: "Students", icon: "users" },
  { href: "/attendance", label: "Attendance", icon: "check" },
  { href: "/fees", label: "Fees", icon: "wallet" },
  { href: "/more", label: "More", icon: "more" },
];


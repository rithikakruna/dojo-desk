import { PageSkeleton } from "@/components/ui";

// Shown at once on every admin navigation while the page's data loads (each page checks the session first).
export default function Loading() {
  return <PageSkeleton />;
}

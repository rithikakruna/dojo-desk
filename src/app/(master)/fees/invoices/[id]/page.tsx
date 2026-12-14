import { redirect } from "next/navigation";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

// Invoices moved to /invoices; old links keep working.
export default async function OldInvoiceLink({ params }: PageProps<"/fees/invoices/[id]">) {
  redirect(`/invoices/${(await params).id}`);
}

import { currentMaster } from "@/lib/session";
import { getInvoice, renderInvoice } from "@/lib/services/invoices";

/** ?download=1 saves the file; otherwise it opens in the browser for printing. */
export async function GET(req: Request, ctx: RouteContext<"/api/invoices/[id]/pdf">) {
  if (!(await currentMaster())) return new Response("Sign in required", { status: 401 });
  const { id } = await ctx.params;
  try {
    const inv = await getInvoice(id);
    const pdf = await renderInvoice(inv);
    const disp = new URL(req.url).searchParams.get("download") ? "attachment" : "inline";
    return new Response(new Uint8Array(pdf), {
      headers: { "content-type": "application/pdf", "content-disposition": `${disp}; filename="invoice-${inv.number}.pdf"`, "cache-control": "private, no-store" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

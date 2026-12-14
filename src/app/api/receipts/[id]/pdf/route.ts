import { currentMaster } from "@/lib/session";
import { receiptPdfForMaster } from "@/lib/services/receipts";

export async function GET(req: Request, ctx: RouteContext<"/api/receipts/[id]/pdf">) {
  if (!(await currentMaster())) return new Response("Sign in required", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  try {
    const { pdf, number } = await receiptPdfForMaster(id);
    return new Response(new Uint8Array(pdf), {
      headers: { "content-type": "application/pdf", "content-disposition": `${new URL(req.url).searchParams.has("download") ? "attachment" : "inline"}; filename="receipt-${number}.pdf"`, "cache-control": "private, no-store" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

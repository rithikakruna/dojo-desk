import { contentType, readFile, verifySigned } from "@/lib/storage";

// O23: links are issued only after an authorisation check and expire after a few minutes.
export async function GET(_req: Request, ctx: RouteContext<"/api/files/[token]">) {
  const rel = verifySigned((await ctx.params).token);
  if (!rel) return new Response("This link has expired.", { status: 403 });
  try {
    const buf = await readFile(rel);
    return new Response(new Uint8Array(buf), { headers: { "Content-Type": contentType(rel), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

import { readFile } from "node:fs/promises";
import path from "node:path";
import { getLeadMagnet } from "@leadops/domain";
import { NextResponse } from "next/server";
import { loadReceiptView } from "@/lib/server/receipt-view";

export const dynamic = "force-dynamic";

// Guides live outside public/: they are only served for a valid, unexpired receipt.
const GUIDES_DIR = path.join(process.cwd(), "assets", "guides");

function notAvailable(status: 404 | 410) {
  const message =
    status === 410
      ? "This download link has expired. Submit the form again to receive a new one."
      : "This download link is not valid.";
  return new NextResponse(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Fallback guide download: works even if the email never arrives. */
export async function GET(_request: Request, ctx: RouteContext<"/g/[token]">) {
  const { token } = await ctx.params;
  const view = await loadReceiptView(token);
  if (!view.ok) return notAvailable(view.reason === "expired" ? 410 : 404);
  const magnet = view.guide ? getLeadMagnet(view.guide.id) : undefined;
  if (!magnet) return notAvailable(404);
  // File names come from the server-side catalogue only; basename() is defence in depth.
  const file = await readFile(path.join(GUIDES_DIR, path.basename(magnet.fileName)));
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${magnet.downloadName}"`,
      "Content-Length": String(file.byteLength),
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

import { json, publicError } from "@/lib/server/public-api";
import { loadReceiptView } from "@/lib/server/receipt-view";

export const dynamic = "force-dynamic";

/** Public, token-scoped guide status. Returns no personal data. */
export async function GET(_request: Request, ctx: RouteContext<"/api/v1/receipts/[token]">) {
  const { token } = await ctx.params;
  const view = await loadReceiptView(token);
  if (!view.ok) {
    return view.reason === "expired"
      ? publicError(410, "expired", "This link has expired.")
      : publicError(404, "not_found", "Receipt not found.");
  }
  const { ok: _ok, token: _token, ...safe } = view;
  return json({ receipt: safe });
}

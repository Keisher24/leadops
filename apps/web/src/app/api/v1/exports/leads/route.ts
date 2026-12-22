import { EXPORT_COLUMNS, exportPage, recordAudit } from "@leadops/db";
import { csvCell } from "@leadops/domain";
import { withActor } from "@/lib/server/api";
import { getDb } from "@/lib/server/db";

export const dynamic = "force-dynamic";

/** Owner-only CSV of safe fields, streamed a page at a time. Every export is audited. */
export const GET = withActor({ permission: "leads.export" }, async (_request, actor) => {
  await recordAudit(getDb(), {
    workspaceId: actor.workspaceId,
    actorType: "user",
    actorUserId: actor.userId,
    action: "leads.exported",
    targetType: "workspace",
    targetId: actor.workspaceId,
  });
  const encoder = new TextEncoder();
  let after: string | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start: (c) => c.enqueue(encoder.encode(`${EXPORT_COLUMNS.join(",")}\r\n`)),
    async pull(c) {
      const rows = await exportPage(getDb(), actor, after);
      const last = rows.at(-1);
      if (!last) return c.close();
      after = last.id;
      const lines = rows.map((r) =>
        EXPORT_COLUMNS.map((k) => {
          const v = r[k];
          return csvCell(v instanceof Date ? v.toISOString() : v);
        }).join(","),
      );
      c.enqueue(encoder.encode(`${lines.join("\r\n")}\r\n`));
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="leadops-leads.csv"',
      "Cache-Control": "no-store",
    },
  });
});

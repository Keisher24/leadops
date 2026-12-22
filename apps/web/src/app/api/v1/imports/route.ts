import { importStatus, stageImport } from "@leadops/db";
import { MAX_IMPORT_BYTES } from "@leadops/domain";
import { withActor } from "@/lib/server/api";
import { getDb } from "@/lib/server/db";
import { json, publicError, readJsonBody } from "@/lib/server/public-api";

export const dynamic = "force-dynamic";

/** Validates and stages a CSV. Nothing reaches the CRM until the import is started. */
export const POST = withActor({ permission: "leads.write", mutation: true }, async (request, actor) => {
  // JSON escaping can grow the file, so allow for that before checking the real size.
  const body = await readJsonBody(request, MAX_IMPORT_BYTES * 2);
  if (!body.ok) return body.response;
  const input = body.value as { csv?: unknown; mapping?: unknown } | null;
  if (
    typeof input?.csv !== "string" ||
    !Array.isArray(input.mapping) ||
    !input.mapping.every((m): m is string | null => m === null || typeof m === "string")
  )
    return publicError(400, "invalid_request", "Send csv text and a column mapping.");
  if (Buffer.byteLength(input.csv) > MAX_IMPORT_BYTES)
    return publicError(413, "payload_too_large", "Use a CSV of 2 MB or less.");
  if (input.csv.includes("\0")) return publicError(422, "invalid_csv", "The file is not plain text.");
  const staged = await stageImport(getDb(), actor, { csv: input.csv, mapping: input.mapping });
  if (!staged.ok) return publicError(422, "invalid_csv", staged.error);
  return json({ import: await importStatus(getDb(), actor, staged.id) }, 201);
});

import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

export function publicError(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  return json({ error: { code, message, ...extra } }, status, headers);
}

/** Uses a well-formed caller request id for tracing, otherwise generates one. */
export function correlationIdFrom(headers: Headers): string {
  const given = headers.get("x-request-id");
  return given && /^[A-Za-z0-9_.:-]{8,100}$/.test(given) ? given : randomUUID();
}

export type BodyResult = { ok: true; value: unknown } | { ok: false; response: Response };

/**
 * Reads a JSON body with a hard byte cap (checked against Content-Length up front and
 * the actual bytes read), so oversize payloads are rejected without parsing.
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<BodyResult> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) {
    return { ok: false, response: publicError(415, "unsupported_media_type", "Send application/json.") };
  }
  const body = await readBytes(request, maxBytes);
  if (!body.ok) return body;
  try {
    return { ok: true, value: JSON.parse(body.bytes.toString("utf8")) };
  } catch {
    return { ok: false, response: publicError(400, "malformed_json", "Request body is not valid JSON.") };
  }
}

/** Reads the exact request bytes under a hard cap (signatures cover bytes, not parsed JSON). */
export async function readBytes(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; bytes: Buffer } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return { ok: false, response: tooLarge(maxBytes) };
  const reader = request.body?.getReader();
  if (!reader)
    return { ok: false, response: publicError(400, "malformed_json", "Request body is required.") };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return { ok: false, response: tooLarge(maxBytes) };
    }
    chunks.push(value);
  }
  return { ok: true, bytes: Buffer.concat(chunks) };
}

function tooLarge(maxBytes: number) {
  return publicError(413, "payload_too_large", `Request body exceeds ${Math.round(maxBytes / 1024)} KB.`);
}

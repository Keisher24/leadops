import { receiveMetaEvents } from "@leadops/db";
import { META_MAX_BYTES, metaChallenge, parseMetaEvents, verifyMetaSignature } from "@leadops/integrations";
import { getDb } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { correlationIdFrom, json, publicError, readBytes } from "@/lib/server/public-api";

export const dynamic = "force-dynamic";

const disabled = () => publicError(404, "not_found", "Not found.");

/** Subscription handshake: echoes the challenge only for the configured verify token. */
export function GET(request: Request) {
  const { META_APP_SECRET, META_VERIFY_TOKEN } = env();
  if (!META_APP_SECRET || !META_VERIFY_TOKEN) return disabled();
  const challenge = metaChallenge(new URL(request.url).searchParams, META_VERIFY_TOKEN);
  if (!challenge) return publicError(403, "verification_failed", "Verification failed.");
  return new Response(challenge, { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}

/**
 * Lead notifications. Verifies the signature over the raw bytes, stores the events and
 * their jobs, then acknowledges. A storage failure returns 5xx so Meta sends it again.
 */
export async function POST(request: Request) {
  const { META_APP_SECRET, META_VERIFY_TOKEN } = env();
  if (!META_APP_SECRET || !META_VERIFY_TOKEN) return disabled();
  const body = await readBytes(request, META_MAX_BYTES);
  if (!body.ok) return body.response;
  if (!verifyMetaSignature(body.bytes, request.headers.get("x-hub-signature-256"), META_APP_SECRET))
    return publicError(401, "invalid_signature", "Signature check failed.");
  const parsed = parseMetaEvents(body.bytes.toString("utf8"));
  if (!parsed.ok) return publicError(400, "invalid_payload", "Unexpected notification format.");
  return json(await receiveMetaEvents(getDb(), parsed.events, correlationIdFrom(request.headers)));
}

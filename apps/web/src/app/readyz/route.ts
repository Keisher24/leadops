import { getWorkerStatus, pingDatabase } from "@leadops/db";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/server/db";

export const dynamic = "force-dynamic";

const WORKER_STALE_MS = 30_000;

/**
 * Readiness: 503 when the database is unreachable. Worker health is reported but does
 * not fail readiness, because accepted work is durable in the outbox while it recovers.
 */
export async function GET() {
  const db = getDb();
  const database = await pingDatabase(db);
  let worker: "ok" | "stale" | "absent" | "unknown" = "unknown";
  if (database) {
    const status = await getWorkerStatus(db, WORKER_STALE_MS);
    worker = status.activeWorkers > 0 ? "ok" : status.lastSeenAt ? "stale" : "absent";
  }
  const body = {
    status: database ? (worker === "ok" ? "ready" : "degraded") : "unavailable",
    checks: { database: database ? "ok" : "failed", worker },
  };
  return NextResponse.json(body, { status: database ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}

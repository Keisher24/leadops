import { loadBaseEnv } from "@leadops/config";

export function databaseUrl(): string {
  return loadBaseEnv().DATABASE_URL;
}

/** Refuse destructive/demo operations against non-local databases unless explicitly allowed. */
export function assertSafeTarget(url: string, operation: string): void {
  const host = new URL(url).hostname;
  const local = ["localhost", "127.0.0.1", "::1", "postgres", "db"].includes(host);
  if (process.env.NODE_ENV === "production" || (!local && process.env.ALLOW_REMOTE_DB_SCRIPTS !== "true")) {
    throw new Error(
      `${operation} refused for host "${host}" (NODE_ENV=${process.env.NODE_ENV ?? "unset"}). ` +
        "Set ALLOW_REMOTE_DB_SCRIPTS=true only for a disposable non-production database.",
    );
  }
}

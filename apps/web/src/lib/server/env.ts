import "server-only";
import { loadWebEnv, type WebEnv } from "@leadops/config";

let cached: WebEnv | undefined;

/** Validated server configuration; throws a descriptive ConfigError when invalid. */
export function env(): WebEnv {
  cached ??= loadWebEnv();
  return cached;
}

// Creates .env from .env.example, or fills in missing secrets in an existing one.
// Never changes a value that is already set and never prints a secret.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const SECRETS = ["BETTER_AUTH_SECRET", "RECEIPT_SIGNING_SECRET", "META_APP_SECRET", "META_VERIFY_TOKEN"];
const file = new URL(process.argv[2] ?? "../.env", import.meta.url);
const created = !existsSync(file);
let text = readFileSync(created ? new URL("../.env.example", import.meta.url) : file, "utf8");
const added = [];
for (const key of SECRETS) {
  const line = new RegExp(`^${key}=(.*)$`, "m");
  if (line.exec(text)?.[1]?.trim()) continue;
  const next = `${key}=${randomBytes(32).toString("hex")}`;
  text = line.test(text) ? text.replace(line, next) : `${text.trimEnd()}\n${next}\n`;
  added.push(key);
}
if (created || added.length) writeFileSync(file, text, { mode: 0o600 });
console.log(created ? "Created .env from .env.example." : "Kept your existing .env.");
console.log(added.length ? `Generated: ${added.join(", ")}` : "All secrets were already set.");

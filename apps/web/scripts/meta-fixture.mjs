// Signs and posts a synthetic Meta lead notification to the local app.
// Usage: pnpm meta:fixture [lead id]   Ids: 9000 + scenario (01-06) + digits.
import { createHmac } from "node:crypto";

const base = process.env.APP_URL || "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) throw new Error("Local APP_URL only");
const secret = process.env.META_APP_SECRET;
if (!secret) throw new Error('Run "pnpm env:setup", then restart the app');
const leadId = process.argv.slice(2).find((a) => a !== "--") ?? `900001${Date.now()}`;
const value = {
  leadgen_id: leadId,
  page_id: "900000000000001",
  form_id: "900000000000002",
  created_time: Math.floor(Date.now() / 1000),
};
const body = JSON.stringify({
  object: "page",
  entry: [{ id: value.page_id, time: value.created_time, changes: [{ field: "leadgen", value }] }],
});
const response = await fetch(new URL("/api/v1/webhooks/meta", base), {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Hub-Signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
  },
  body,
}).catch(() => null);
if (!response) {
  console.error(`Nothing answered at ${base}. Start the app with "pnpm dev" in another window first.`);
  process.exit(1);
}
console.log(response.status, await response.text());
console.log(`Search Leads for meta.${leadId}@native.example.test`);
if (!response.ok) process.exitCode = 1;

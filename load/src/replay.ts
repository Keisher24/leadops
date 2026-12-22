/** 100 identical submissions and 100 identical signed provider events at once. */
import { signMetaPayload } from "@leadops/integrations";
import { sql } from "drizzle-orm";
import { BASE, loadDb, postSubmission, report, sleep, submissionBody } from "./lib";

const { db, close } = loadDb();
const run = Date.now().toString(36);
const secret = process.env.META_APP_SECRET ?? "";
const tally = async (responses: Response[]) => {
  const out: Record<string, number> = {};
  for (const r of responses) out[r.status] = (out[r.status] ?? 0) + 1;
  return out;
};
const body = submissionBody(run, 1);
const web = await tally(await Promise.all(Array.from({ length: 100 }, () => postSubmission(body))));
const conflict = (await postSubmission({ ...body, answers: { ...body.answers, company: "Changed" } })).status;

const leadId = `900001${Date.now()}`;
const event = JSON.stringify({
  object: "page",
  entry: [
    {
      id: 1,
      time: 1,
      changes: [
        {
          field: "leadgen",
          value: {
            leadgen_id: leadId,
            page_id: "900000000000001",
            form_id: "900000000000002",
            created_time: Math.floor(Date.now() / 1000),
          },
        },
      ],
    },
  ],
});
const signature = signMetaPayload(Buffer.from(event), secret);
const hook = (sig: string) =>
  fetch(`${BASE}/api/v1/webhooks/meta`, {
    method: "POST",
    headers: { "X-Hub-Signature-256": sig },
    body: event,
  });
const webhook = await tally(await Promise.all(Array.from({ length: 100 }, () => hook(signature))));
const forged = (await hook(`sha256=${"0".repeat(64)}`)).status;

const effects = async () =>
  (
    await db.execute<Record<string, number>>(sql`select
    (select count(*)::int from submission where idempotency_key = ${body.idempotencyKey}) as web_submissions,
    (select count(*)::int from delivery d join submission s on s.id = d.submission_id where s.idempotency_key = ${body.idempotencyKey}) as web_guides,
    (select count(*)::int from inbound_event where external_id = ${leadId}) as meta_events,
    (select count(*)::int from submission where external_id = ${leadId}) as meta_submissions,
    (select count(*)::int from delivery d join submission s on s.id = d.submission_id where s.external_id = ${leadId}) as meta_guides`)
  ).rows[0];
let result = await effects();
for (let i = 0; i < 60 && !result?.meta_guides; i++) {
  await sleep(500);
  result = await effects();
}
report("replay", { web, conflict, webhook, forged, effects: result });
await close();
if (conflict !== 409 || forged !== 401 || Object.values(result ?? {}).some((v) => v !== 1))
  process.exitCode = 1;

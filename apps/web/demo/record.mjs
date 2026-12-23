// Records docs/demo/leadops-demo.mp4 from the real app. Every result on screen is produced live.
// Usage: pnpm build, then DEMO_DATABASE_URL=postgres://.../leadops_demo pnpm demo:record
// The database is erased. Needs ffmpeg and Playwright's Chromium.
import { spawn, spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { LAUNCH, studio, VIEW } from "./studio.mjs";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const docs = join(root, "docs/demo");
const url = new URL(process.env.DEMO_DATABASE_URL ?? "postgres://missing/");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.endsWith("_demo"))
  throw new Error("Set DEMO_DATABASE_URL to a disposable local database whose name ends in _demo");
const base = "http://localhost:3100";
const secret = () => randomBytes(32).toString("hex");
const env = {
  ...process.env,
  DATABASE_URL: url.href,
  APP_URL: base,
  DEMO_MODE: "true",
  LIVE_INTEGRATIONS_ENABLED: "false",
  WORKFLOWS_ENABLED: "true",
  MAIL_PROVIDER: "mock",
  AI_PROVIDER: "mock",
  CALENDAR_PROVIDER: "mock",
  META_PROVIDER: "mock",
  LOG_LEVEL: "fatal",
  SEED_DEMO_PASSWORD: "leadops-demo-password",
  SEED_LEAD_COUNT: "60",
  BETTER_AUTH_SECRET: secret(),
  RECEIPT_SIGNING_SECRET: secret(),
  META_APP_SECRET: secret(),
  META_VERIFY_TOKEN: secret(),
};
const pnpm = (...args) => spawn("pnpm", args, { cwd: root, env, stdio: "ignore", detached: true });
const running = new Set();
function start(...args) {
  const child = pnpm(...args);
  running.add(child);
  return child;
}
function stop(child) {
  running.delete(child);
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {}
}
process.on("exit", () => running.forEach(stop));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(1));

async function sendMetaLead(id) {
  const value = {
    leadgen_id: id,
    page_id: "900000000000001",
    form_id: "900000000000002",
    created_time: Math.floor(Date.now() / 1000),
  };
  const body = JSON.stringify({
    object: "page",
    entry: [{ id: value.page_id, time: value.created_time, changes: [{ field: "leadgen", value }] }],
  });
  const signature = createHmac("sha256", env.META_APP_SECRET).update(body).digest("hex");
  const response = await fetch(`${base}/api/v1/webhooks/meta`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": `sha256=${signature}` },
    body,
  });
  if (!response.ok) throw new Error(`webhook answered ${response.status}`);
  return response.json();
}

const results = JSON.parse(readFileSync(join(docs, "results.json"), "utf8"));
const card = (body) => `<!doctype html><style>
  body{margin:0;height:${VIEW.height}px;display:grid;place-content:center;background:#fff;color:#0a0a0a;font:400 20px/1.5 Geist,-apple-system,"Segoe UI",sans-serif}
  main{width:1000px} h1{font-size:52px;line-height:1.1;letter-spacing:-.03em;margin:0 0 20px;font-weight:600} h2{font-size:34px;letter-spacing:-.02em;margin:0 0 24px;font-weight:600}
  p{margin:0;color:#666;max-width:760px} table{width:100%;border-collapse:collapse} td{padding:13px 0;border-top:1px solid #e5e5e5;vertical-align:top} td:last-child{font-weight:600;text-align:right}
  ul{margin:0;padding:0;list-style:none} li{padding:12px 0;border-top:1px solid #e5e5e5} small{display:block;margin-top:20px;color:#666;font-size:15px}
</style><main>${body}</main>`;

const reset = spawnSync("pnpm", ["db:reset"], { cwd: root, env, encoding: "utf8" });
if (reset.status !== 0) throw new Error(reset.stderr || reset.stdout);
start("--filter", "@leadops/web", "exec", "next", "start", "--port", "3100");
let worker = start("--filter", "@leadops/worker", "start");
await expect
  .poll(async () => (await fetch(`${base}/readyz`).catch(() => null))?.status, { timeout: 30_000 })
  .toBe(200);

mkdirSync(docs, { recursive: true });
const browser = await chromium.launch(LAUNCH);
const film = await studio(browser, join(tmpdir(), "leadops-demo"));
const { page, say, wait, click, type, point, scroll, roll, cut } = film;
const still = (name) => page.screenshot({ path: join(docs, `${name}.png`) });
const button = (name, exact = true) => page.getByRole("button", { name, exact });
const heading = (name) => page.getByRole("heading", { name });
async function show(html) {
  await page.goto("about:blank");
  await page.setContent(card(html));
}

try {
  // 1. What this is
  await show(
    "<h1>LeadOps</h1><p>Turns an ad click into a ranked lead, a booked call and a measured result.</p><small>Every person and business shown is fictional. Email, calendar, Meta and text review are simulated.</small>",
  );
  await roll();
  await say("LeadOps shows a small team who to call first, and why.", 5);

  // 2. A prospect arrives
  cut();
  await page.goto(`${base}/f/agency-guide?utm_source=demo&utm_medium=paid_social&utm_campaign=agency_guide`);
  await roll();
  await say("Someone clicks an ad and lands here. The link's tags say which campaign sent them.", 3.5);
  await scroll(560);
  await wait(1.2);
  await scroll(0);
  await say("The offer is a free guide. To get it, they answer a few questions.");
  await click(page.getByRole("link", { name: "Claim your free PDF" }).first());
  await page.waitForURL(/apply$/);
  await wait(0.6);
  await type(page.getByLabel("Full name"), "Jamie Rivera");
  await type(page.getByLabel("Work email"), "jamie@northside-plumbing.example.test");
  await type(page.getByLabel("Company name"), "Northside Plumbing (demo)");
  await click(button("Continue"));
  await say("The questions cover fit, budget, timing and who decides.");
  for (const name of ["Operating with customers", "$5,000+", "Within 2 weeks", "I decide"])
    await click(page.getByRole("radio", { name, exact: true }));
  await click(button("Continue"));
  await say("They can also explain the problem in their own words.");
  for (const name of ["More qualified leads", "Lower cost per customer"])
    await click(page.getByRole("checkbox", { name }));
  await type(
    page.getByLabel("What is getting in the way?"),
    "Our leads are poor quality. We lost 8 bookings last month.",
  );
  await wait(0.8);
  await click(button("Continue"));
  await say("Follow-up is their choice. Nothing is ticked for them.");
  await page.getByLabel("Your time zone").selectOption("America/New_York");
  await click(page.getByRole("checkbox", { name: /A team member may call/ }));
  await wait(0.8);
  await click(button("Continue"));
  await say("They check their answers and send.");
  await wait(1.5);
  await click(button("Send me the guide"));
  await page.waitForURL(/thanks/);
  await say("The lead is saved before this page appears. The guide email is simulated.");
  await expect(page.getByRole("status").filter({ hasText: "Email status" })).toContainText("simulated");
  await wait(3);

  // 3. The setter's queue
  cut();
  await page.goto(`${base}/login`, { waitUntil: "networkidle" });
  await page.getByLabel("Email").fill("setter@demo.leadops.test");
  await page.getByLabel("Password").fill(env.SEED_DEMO_PASSWORD);
  await button("Sign in").click();
  await page.waitForURL(/\/app$/);
  await page.goto(`${base}/app/leads`, { waitUntil: "networkidle" });
  await roll();
  await say("Now the sales team's side. Jamie is already at the top of the list.", 3.5);
  await click(button("Hot"));
  await page.waitForURL(/view=hot/);
  await say("Hot puts the best leads first, ranked by their answers.");
  await wait(1);
  await still("hot-leads");
  await wait(2.5);

  // 4. Why this score
  await click(page.getByRole("link", { name: "Jamie Rivera" }));
  await expect(page.getByText("100 / 100")).toBeVisible();
  await say(
    "Every point is explained. Fixed rules set the score, so the same answers always score the same.",
    5,
  );
  await say("Text review only adds points when it can quote the person's own words.");
  await point(heading("Written evidence"));
  await expect(page.locator("blockquote")).toHaveCount(2);
  await wait(1);
  await still("lead-evidence");
  await wait(3.5);

  // 5. Contrasting leads
  await say("Compare Jordan: urgent and ready, but the budget is below what this business needs.");
  await page.goto(`${base}/app/leads?q=Jordan+Demo`);
  await click(page.getByRole("link", { name: "Jordan Demo" }));
  await expect(heading(/Budget limited/)).toBeVisible();
  await wait(4);
  await say("Casey isn't sure about budget. The system asks a person to check instead of guessing.");
  await page.goto(`${base}/app/leads?q=Casey+Demo`);
  await click(page.getByRole("link", { name: "Casey Demo" }));
  await expect(heading(/Needs review/)).toBeVisible();
  await wait(4);

  // 6. Call and book
  cut();
  await page.goto(`${base}/app/leads?q=Jamie+Rivera`);
  await page.getByRole("link", { name: "Jamie Rivera" }).click();
  await expect(heading("Follow-up")).toBeVisible();
  await roll();
  await say("Back to Jamie. The setter calls and logs the outcome.");
  await page.getByLabel("Task or call outcome").selectOption("answered");
  await type(page.getByLabel("Outcome or next step"), "Confirmed budget. Wants to start in January.");
  await click(button("Save follow-up"));
  await expect(heading("Book discovery meeting")).toBeVisible();
  await say("Then books a time. It won't book unless the setter confirms Jamie agreed.");
  await point(page.getByLabel("Available times"));
  await page.getByLabel("Available times").selectOption({ index: 4 });
  await wait(1);
  await click(page.getByRole("checkbox", { name: /prospect agreed/ }));
  await click(button("Book simulated meeting"));
  await expect(page.getByText("Confirmed · simulated")).toBeVisible();
  await wait(2);
  await expect(async () => {
    await page.reload();
    await expect(page.getByText("Confirmation simulated", { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await say("Booked. Two people can't take the same slot, and every step is kept in the history.");
  await point(heading("History"));
  await wait(1);
  await still("booked");
  await wait(3);

  // 7. Failure and recovery
  cut();
  stop(worker);
  const sent = [await sendMetaLead("900001777"), await sendMetaLead("900001777")];
  if (sent[0].accepted !== 1 || sent[1].duplicates !== 1) throw new Error("unexpected webhook result");
  await expect
    .poll(
      async () => {
        await page.goto(`${base}/app/dashboard`);
        return page.getByText("The background worker is not running", { exact: false }).count();
      },
      { timeout: 90_000, intervals: [3000] },
    )
    .toBeGreaterThan(0);
  await roll();
  await say(
    "What if something breaks? Here the background worker was stopped, and the dashboard says so.",
    5,
  );
  cut();
  await page.goto(`${base}/app/leads?q=900001777`);
  await expect(page.getByText("0 leads")).toBeVisible();
  await roll();
  await say("Meanwhile, Meta sent a new lead, twice. It isn't in the list yet, but it's stored safely.", 5);
  worker = start("--filter", "@leadops/worker", "start");
  await say("The worker starts again...");
  await expect(async () => {
    await page.reload();
    await expect(page.getByText("1 lead", { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
  await say("...and the lead appears. Sent twice, saved once.", 4.5);

  // 8. Results for the owner
  await click(page.getByRole("link", { name: "Dashboard" }));
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await say("The dashboard follows leads from visit to sale, and shows the counts behind every rate.");
  await wait(2);
  await still("dashboard");
  await wait(3);
  await scroll(620);
  await say("It also shows how fast the team responds and which campaigns bring in customers.", 5);

  // 9. Evidence and limits
  cut();
  await show(
    `<h2>Tested, with the results on record</h2><table>${results.checks
      .map(([what, result]) => `<tr><td>${what}</td><td>${result}</td></tr>`)
      .join("")}</table><small>${results.note}</small>`,
  );
  await roll();
  await say("Automated tests cover it, and load runs on one laptop met their targets.", 8);
  cut();
  await show(
    `<h2>What this does not prove</h2><ul>${results.limits.map((l) => `<li>${l}</li>`).join("")}</ul>`,
  );
  await roll();
  await say("It's a working demo. A pilot with a real business comes next.", 7);
  const seconds = await film.finish(join(docs, "leadops-demo.mp4"));
  console.log(`Recorded ${Math.round(seconds)} s to docs/demo/leadops-demo.mp4`);
} finally {
  await browser.close();
  running.forEach(stop);
}

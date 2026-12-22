import { createHmac } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { clientIp, ORIGIN, SLUG } from "./funnel-helpers";
import { ROLE_STATE } from "./helpers";

const secret = process.env.META_APP_SECRET ?? "";

async function checkLayout(page: Page, name: string) {
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      axe.violations
        .filter((v) => ["serious", "critical"].includes(v.impact ?? ""))
        .map((v) => ({ id: v.id, targets: v.nodes.map((node) => node.target) })),
    ).toEqual([]);
    if (process.env.M6_SHOTS)
      await page.screenshot({ path: `../../docs/screenshots/m6/${name}-${width}.png`, fullPage: true });
  }
}

function notify(request: APIRequestContext, leadId: string, signature?: string) {
  const value = `{"leadgen_id":${leadId},"page_id":900000000000001,"form_id":900000000000002,"created_time":${Math.floor(Date.now() / 1000)}}`;
  const body = `{"object":"page","entry":[{"id":1,"time":1,"changes":[{"field":"leadgen","value":${value}}]}]}`;
  return request.post("/api/v1/webhooks/meta", {
    data: Buffer.from(body),
    headers: {
      "Content-Type": "application/json",
      "X-Hub-Signature-256": signature ?? `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
    },
  });
}

test.describe("owner", () => {
  test.use({ storageState: ROLE_STATE["owner@demo.leadops.test"] });

  test("dashboard shows rates with counts and filters by campaign and date", async ({ page }) => {
    await page.goto("/app");
    await page.getByRole("link", { name: "View conversion dashboard" }).click();
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await expect(
      page.getByRole("row", { name: /Qualified Of leads with enough information \d+ of \d+/ }),
    ).toBeVisible();
    const chart = page.getByRole("slider", { name: /Leads per day/ });
    await chart.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(chart).toHaveAttribute("aria-valuetext", /leads$/);
    await checkLayout(page, "dashboard");
    await page.getByLabel("Assigned to").selectOption("none");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/assignee=none/);
    await expect(page.getByText("Visits cannot be split by assignee.")).toBeVisible();
    await page.goto("/app/dashboard?from=2001-01-01&to=2001-01-02");
    await expect(page.getByText("No leads in this period.", { exact: false })).toBeVisible();
    await expect(page.getByRole("row", { name: /Booked Of qualified leads 0 of 0 N\/A/ })).toBeVisible();
    await page.goto("/app/dashboard?from=nonsense&to=2001-01-02");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("not valid");
  });

  test("a signed Meta lead appears once in the queue", async ({ page, request }) => {
    const leadId = `900001${Date.now()}`;
    const first = await notify(request, leadId);
    expect(first.status()).toBe(200);
    expect(await first.json()).toEqual({ accepted: 1, duplicates: 0, unmapped: 0 });
    expect(await (await notify(request, leadId)).json()).toEqual({ accepted: 0, duplicates: 1, unmapped: 0 });
    const search = `/api/v1/leads?q=${leadId}`;
    await expect
      .poll(async () => (await (await page.request.get(search)).json()).total, { timeout: 15_000 })
      .toBe(1);
    const { leads } = await (await page.request.get(search)).json();
    expect(leads[0]).toMatchObject({
      source: "meta_instant_form",
      segment: "qualified_now",
      contactable: true,
    });
    await page.goto(`/app/leads/${leads[0].id}`);
    await expect(page.getByText("Morgan Meta (synthetic)").first()).toBeVisible();
  });

  test("export is a neutralized attachment", async ({ page }) => {
    const response = await page.request.get("/api/v1/exports/leads");
    expect(response.headers()["content-disposition"]).toContain("attachment");
    const text = await response.text();
    expect(text.split("\r\n")[0]).toBe(
      "full_name,company,email,phone,stage,segment,score,source,follow_up_permission,created_at",
    );
    expect(text).toContain("alex@harbor-roofing.example.test");
    expect(text).toContain("\"'+1");
    expect(text).not.toContain("isolation.example.test");
  });
});

test.describe("setter", () => {
  test.use({ storageState: ROLE_STATE["setter@demo.leadops.test"] });

  test("maps a CSV, reviews problems and imports in the background", async ({ page }) => {
    const n = Date.now();
    const rows = Array.from(
      { length: 120 },
      (_, i) => `"Import ${i}, Jr",imp${n}.${i}@example.test,Import Co,ignored`,
    );
    await page.goto("/app/import");
    // Retried because a file chosen before the page hydrates has no change handler yet.
    await expect(async () => {
      await page.getByLabel("CSV file").setInputFiles({
        name: "leads.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          [
            "Name,Work Email,Company,Private note",
            ...rows,
            `Again,imp${n}.0@example.test,Co,x`,
            "Broken,nope,Co,x",
          ].join("\n"),
        ),
      });
      await expect(page.getByRole("button", { name: "Match columns" })).toBeEnabled({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    await page.getByRole("button", { name: "Match columns" }).click();
    await expect(page.getByLabel("Field for Name", { exact: true })).toHaveValue("full_name");
    await expect(page.getByLabel("Field for Private note")).toHaveValue("");
    await checkLayout(page, "import-mapping");
    await page.getByRole("button", { name: "Check file" }).click();
    await expect(page.getByRole("heading", { name: "Review import" })).toBeVisible();
    await expect(page.getByText("Same email as row 2.")).toBeVisible();
    await expect(page.getByText("email is not valid.")).toBeVisible();
    await checkLayout(page, "import-review");
    await page.getByRole("button", { name: "Import 120 leads" }).click();
    await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("120 leads added.")).toBeVisible();
    await page.goto("/app/leads");
    await page.getByLabel("Search leads").fill(`imp${n}`);
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("120 leads")).toBeVisible();
  });

  test("cannot export or replay jobs", async ({ page }) => {
    expect((await page.request.get("/api/v1/exports/leads")).status()).toBe(403);
    const replay = await page.request.post("/api/v1/jobs/replay", { headers: { Origin: ORIGIN } });
    expect(replay.status()).toBe(403);
    expect(
      (
        await page.request.post("/api/v1/imports", { data: {}, headers: { Origin: "https://evil.test" } })
      ).status(),
    ).toBe(403);
    expect((await page.request.get("/api/v1/leads?page=500")).status()).toBe(400);
  });
});

test("reviewer reads metrics but cannot import", async ({ browser }) => {
  const context = await browser.newContext({ storageState: ROLE_STATE["reviewer@demo.leadops.test"] });
  const page = await context.newPage();
  await page.goto("/app/dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  const post = await page.request.post("/api/v1/imports", {
    data: { csv: "a", mapping: [] },
    headers: { Origin: ORIGIN },
  });
  expect(post.status()).toBe(403);
  await context.close();
});

test("public boundaries reject forged and anonymous requests", async ({ request, page }) => {
  expect((await notify(request, "9000011", `sha256=${"0".repeat(64)}`)).status()).toBe(401);
  const token = process.env.META_VERIFY_TOKEN ?? "";
  const challenge = (t: string) =>
    request.get(`/api/v1/webhooks/meta?hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=${t}`);
  expect(await (await challenge(token)).text()).toBe("1158201444");
  expect((await challenge("wrong")).status()).toBe(403);
  for (const path of ["leads", "exports/leads", "imports/3f1c2a4e-8b7d-4c1e-9f0a-1b2c3d4e5f60"])
    expect((await request.get(`/api/v1/${path}`)).status()).toBe(401);
  const visit = await request.post(`/api/v1/funnels/${SLUG}/visits`, {
    headers: { Origin: "https://evil.test", "X-Forwarded-For": clientIp() },
  });
  expect(visit.status()).toBe(403);
  // One anonymous count per browser session, not one per page load.
  const counted: number[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/visits")) counted.push(r.status());
  });
  await page.goto(`/f/${SLUG}`);
  await expect.poll(() => counted).toEqual([204]);
  await page.reload();
  await page.waitForLoadState("networkidle");
  expect(counted).toEqual([204]);
});

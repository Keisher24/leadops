import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { answers, postSubmission, submissionBody, uniqueEmail } from "./funnel-helpers";
import { ROLE_STATE } from "./helpers";

test.use({ storageState: ROLE_STATE["setter@demo.leadops.test"] });

async function openLead(page: Page, permissions: string[]) {
  const email = uniqueEmail("voice");
  const number = `+1202555${String(Math.floor(Math.random() * 9000) + 1000)}`;
  const res = await postSubmission(
    page.request,
    submissionBody(email, {
      answers: answers(email, {
        phone: number,
        business_budget: "unsure",
        contact_permissions: permissions,
      }),
    }),
  );
  expect(res.status()).toBe(201);
  await page.goto(`/app/leads?q=${encodeURIComponent(email)}`);
  await page.getByRole("link", { name: "Avery Example" }).click();
  await expect(page.getByRole("heading", { name: "AI call" })).toBeVisible();
}
async function request(page: Page, lead: string) {
  await page.getByLabel("Practice lead").selectOption({ label: lead });
  await page.getByRole("button", { name: "Request AI call" }).click();
  await expect(page.getByRole("heading", { name: "Waiting for an owner" })).toBeVisible();
}
/** Approves as the owner, at any time of day. */
async function approve(browser: Browser, url: string) {
  const context = await browser.newContext({ storageState: ROLE_STATE["owner@demo.leadops.test"] });
  const page = await context.newPage();
  await page.goto("/app/voice");
  await expect(page.locator(`a[href="${new URL(url).pathname}"]`)).toBeVisible();
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Approve this call?" })).toBeVisible();
  const now = page.getByRole("button", { name: "Run practice call now" });
  await ((await now.isVisible()) ? now : page.getByRole("button", { name: "Approve call" })).click();
  await expect(page.getByRole("heading", { name: "Approve this call?" })).toHaveCount(0);
  return { page, context };
}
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
        .map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
    ).toEqual([]);
    if (process.env.VOICE_SHOTS)
      await page.screenshot({ path: `${process.env.VOICE_SHOTS}/${name}-${width}.png`, fullPage: true });
  }
}

test("an approved AI call asks what is missing, books and shows its transcript", async ({
  page,
  browser,
}) => {
  await openLead(page, ["human_follow_up", "ai_calls"]);
  const leadUrl = page.url();
  await checkLayout(page, "lead");
  await request(page, "Vague at first, then books");
  await expect(page.getByRole("button", { name: /Approve|practice/ })).toHaveCount(0);
  const owner = await approve(browser, page.url());
  await expect(owner.page.getByText("Meeting booked", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(owner.page.getByText("Saved budget: $2,000–$4,999")).toBeVisible();
  await expect(owner.page.getByText("Not booked: no clear yes")).toBeVisible();
  await expect(owner.page.getByText(/^You’re booked for/)).toBeVisible();
  await checkLayout(owner.page, "call");
  await owner.page.goto("/app/voice");
  await checkLayout(owner.page, "voice");
  await owner.context.close();
  await page.goto(leadUrl);
  await expect(page.getByRole("heading", { name: "Discovery meeting" })).toBeVisible();
  await expect(page.getByText("Answered on the AI call")).toBeVisible();
  await expect(page.getByRole("link", { name: "Meeting booked" })).toBeVisible();
});

test("an opt-out on the call stops all contact", async ({ page, browser }) => {
  await openLead(page, ["human_follow_up", "ai_calls"]);
  const leadUrl = page.url();
  await request(page, "Says stop calling");
  const owner = await approve(browser, page.url());
  await expect(owner.page.getByText("Asked us to stop", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(owner.page.getByText("Marked do not contact")).toBeVisible();
  await owner.context.close();
  await page.goto(leadUrl);
  await expect(page.getByText("Do not contact.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Request AI call" })).toHaveCount(0);
});

test("AI calls need their own permission, and a request can be cancelled", async ({ page, browser }) => {
  await openLead(page, ["human_follow_up"]);
  await expect(page.getByRole("button", { name: "Request AI call" })).toHaveCount(0);
  const form = page.locator("form", { has: page.getByRole("button", { name: "Save AI call permission" }) });
  await form.getByLabel("How did they agree?").selectOption({ label: "On a phone call" });
  await form.getByLabel("When, and what did they say?").fill("Today. Fine with an AI calling.");
  await form.getByRole("button").click();
  await expect(page.getByText("Permission for AI calls recorded")).toBeVisible();
  await request(page, "Answers everything and books");
  const reviewer = await browser.newContext({ storageState: ROLE_STATE["reviewer@demo.leadops.test"] });
  const readOnly = await reviewer.newPage();
  await readOnly.goto(page.url());
  await expect(readOnly.getByRole("heading", { name: "Waiting for an owner" })).toBeVisible();
  await expect(readOnly.getByRole("button", { name: /Cancel|Approve|Decline/ })).toHaveCount(0);
  await reviewer.close();
  const outsider = await browser.newContext({ storageState: ROLE_STATE["owner@isolation.leadops.test"] });
  const elsewhere = await outsider.newPage();
  await elsewhere.goto(page.url());
  await expect(elsewhere.getByText("AI call to")).toHaveCount(0);
  await outsider.close();
  await page.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByText("Cancelled by staff.")).toBeVisible();
});

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { answers, postSubmission, submissionBody, uniqueEmail } from "./funnel-helpers";
import { ROLE_STATE } from "./helpers";

test.use({ storageState: ROLE_STATE["setter@demo.leadops.test"] });

async function openLead(page: Page) {
  const email = uniqueEmail("meeting");
  const res = await postSubmission(
    page.request,
    submissionBody(email, { answers: answers(email, { contact_permissions: ["human_follow_up"] }) }),
  );
  expect(res.status()).toBe(201);
  await page.goto("/app/leads");
  await page.getByLabel("Search leads").fill(email);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("link", { name: "Avery Example" }).click();
  await expect(page.getByText(email, { exact: false }).first()).toBeVisible();
}
async function change(page: Page, value: string) {
  await page.locator("select[name=action]").selectOption(value);
  await page.locator("#note").fill("Confirmed in conversation");
  await page.getByRole("button", { name: "Save change" }).click();
}
test("no answer creates a callback and opt-out removes outreach controls", async ({ page }) => {
  await openLead(page);
  await page.getByLabel("Task or call outcome").selectOption("no_answer");
  await page.getByLabel(/^Next follow-up/).fill("2099-06-12T13:00");
  await page.getByLabel("Outcome or next step").fill("Call again after lunch");
  await page.getByRole("button", { name: "Save follow-up" }).click();
  await expect(page.getByText(/Due .*1:00 PM/)).toBeVisible();
  await change(page, "suppress");
  await expect(page.getByText("Do not contact.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save follow-up" })).toHaveCount(0);
});
test("setter books only with agreement and sees a worker receipt", async ({ page }) => {
  await openLead(page);
  await change(page, "stage|contacted");
  await expect(page.locator("header").filter({ hasText: "Contacted" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Move to Verified qualified" })).toHaveCount(0);
  const slot = page.getByLabel("Available times");
  await slot.selectOption({ index: 3 });
  const book = page.getByRole("button", { name: "Book simulated meeting" });
  await book.click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await book.hover();
    await book.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((animation) => animation.finished));
    });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      axe.violations
        .filter((v) => ["serious", "critical"].includes(v.impact ?? ""))
        .map((v) => ({ id: v.id, targets: v.nodes.map((node) => node.target) })),
    ).toEqual([]);
    if (process.env.M5_SHOTS) {
      await page
        .getByRole("heading", { name: "Book discovery meeting" })
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: `../../docs/screenshots/m5/booking-${width}.png` });
    }
  }
  await page.getByRole("checkbox").check();
  await book.click();
  await expect(page.getByText("Confirmed · simulated")).toBeVisible();
  await expect
    .poll(
      async () => {
        await page.reload();
        return page.getByText("Confirmation simulated", { exact: true }).isVisible();
      },
      { timeout: 15000 },
    )
    .toBe(true);
  const pipeline = page.locator("optgroup[label=Pipeline] option");
  await expect(pipeline).toHaveText(["Move to Won", "Move to Lost"]);
  await change(page, "stage|lost");
  await expect(page.locator("header").filter({ hasText: "Lost" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Discovery meeting" })).toHaveCount(0);
  await expect(page.getByText("Call booked → Lost")).toBeVisible();
});
test("a lead added by hand can be followed up once staff record permission", async ({ page, browser }) => {
  const email = uniqueEmail("permission");
  await page.goto("/app/import");
  await page.locator('[name="full_name"]').fill("Permission Example");
  await page.locator('[name="email"]').fill(email);
  await page.locator('[name="company"]').fill("Example");
  await page.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByText(/Saved 1/)).toBeVisible();
  await page.goto(`/app/leads?q=${encodeURIComponent(email)}`);
  await page.getByRole("link", { name: "Permission Example" }).click();
  await expect(page.locator("header").filter({ hasText: "Human follow-up blocked" })).toBeVisible();
  const shot = async (name: string) => {
    if (!process.env.PERMISSION_SHOTS) return;
    await page.locator("#lead-actions").evaluate((el) => el.scrollIntoView());
    await page.screenshot({ path: `${process.env.PERMISSION_SHOTS}/${name}.png` });
  };
  const save = page.getByRole("button", { name: "Save permission" });
  await save.click(); // Nothing is preselected, so this must not submit.
  await expect(page.locator("header").filter({ hasText: "Human follow-up blocked" })).toBeVisible();
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => v.id),
    ).toEqual([]);
    await shot(`permission-${width}`);
  }
  const reviewer = await browser.newContext({ storageState: ROLE_STATE["reviewer@demo.leadops.test"] });
  const readOnly = await reviewer.newPage();
  await readOnly.goto(page.url());
  await expect(readOnly.getByText(/has not agreed to be contacted/)).toBeVisible();
  await expect(readOnly.getByRole("button", { name: "Save permission" })).toHaveCount(0);
  await reviewer.close();
  await page.getByLabel("How did they agree?").selectOption({ label: "On a phone call" });
  await page.getByLabel("When, and what did they say?").fill("Today. Asked us to call back.");
  await save.click();
  await expect(page.locator("header").filter({ hasText: "Human follow-up permitted" })).toBeVisible();
  await expect(page.getByText("How they agreed: On a phone call")).toBeVisible();
  await shot("recorded");
  await page.getByLabel("Lead’s time zone").selectOption("timezone|America/Toronto");
  await page.getByLabel("How do you know?").fill("They said Toronto");
  await page.getByRole("button", { name: "Save time zone" }).click();
  await expect(page.getByRole("button", { name: "Save follow-up" })).toBeVisible();
  await shot("follow-up");
  await change(page, "revoke");
  await expect(page.locator("header").filter({ hasText: "Human follow-up blocked" })).toBeVisible();
  await expect(page.getByText("Permission to contact removed")).toBeVisible();
  await expect(save).toBeVisible();
});
test.describe("staff in another time zone", () => {
  test.use({ timezoneId: "America/Los_Angeles" });
  test("sees their own clock beside the lead's and can correct the lead's zone", async ({ page }) => {
    await openLead(page);
    await expect(page.locator("header").filter({ hasText: "Central (Chicago)" })).toBeVisible();
    await change(page, "timezone|America/Toronto");
    await expect(page.getByText("Time zone: Central (Chicago) → Eastern (Toronto, Montreal)")).toBeVisible();
    await change(page, "stage|contacted");
    const slots = page.getByLabel("Available times");
    const nine = slots.locator("option", { hasText: /9:00 AM E[SD]T/ }).first();
    await expect(nine).toHaveText(/\(yours: \w{3} 6:00 AM P[SD]T\)/);
    await slots.selectOption((await nine.getAttribute("value")) ?? "");
    await expect(page.getByText(/^Your time: \w{3} 6:00 AM P[SD]T$/)).toBeVisible();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Book simulated meeting" }).click();
    await expect(page.getByText(/^Your time: \w{3} 6:00 AM P[SD]T$/)).toBeVisible();
    await change(page, "stage|lost");
    await expect(page.locator("header").filter({ hasText: "Lost" })).toBeVisible();
  });
});

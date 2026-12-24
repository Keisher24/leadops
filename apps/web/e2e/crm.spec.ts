import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ROLE_STATE } from "./helpers";

test.use({ storageState: ROLE_STATE["owner@demo.leadops.test"] });
test("ranked queue, lead review and pipeline across screen sizes", async ({ page }) => {
  await page.goto("/app/leads");
  await page.getByRole("button", { name: "Hot", exact: true }).click();
  await expect(page.getByRole("button", { name: "Hot", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const screen of ["queue", "detail", "pipeline", "import"]) {
    if (screen === "detail") await page.locator("tbody a").first().click();
    if (screen === "pipeline") await page.goto("/app/pipeline");
    if (screen === "import") await page.goto("/app/import");
    await expect(page.locator("h1")).toBeVisible();
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.M3_SHOTS)
        await page.screenshot({ path: `../../docs/screenshots/m3/${screen}-${width}.png` });
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        results.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => v.id),
      ).toEqual([]);
    }
  }
});
test("manual add, override and CSV preview", async ({ page }) => {
  const n = Date.now();
  await page.goto("/app/import");
  await page.locator('[name="full_name"]').fill("CRM Example");
  await page.locator('[name="email"]').fill(`crm${n}@example.test`);
  await page.locator('[name="company"]').fill("Example");
  await page.getByText("Add lead", { exact: true }).click();
  await expect(page.getByText(/Saved 1/)).toBeVisible();
  await page
    .getByLabel("CSV data")
    .fill(`full_name,email,company\nCSV Example,b${n}@example.test,"Demo, Inc"`);
  await page.getByRole("button", { name: "Match columns" }).click();
  await page.getByRole("button", { name: "Check file" }).click();
  await page.getByRole("button", { name: "Import 1 lead" }).click();
  await expect(page.getByText("1 lead added.")).toBeVisible({ timeout: 15_000 });
  await page.goto("/app/leads");
  await page.getByLabel("Search leads").fill(`crm${n}@example.test`);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByText("CRM Example", { exact: true }).first().click();
  await page
    .locator("form", { has: page.locator("#note") })
    .locator("select")
    .selectOption("override|qualified_later");
  await page.locator("#note").fill("Revisit next quarter");
  await page.getByText("Save change").click();
  await expect(page.getByText("Revisit next quarter")).toBeVisible();
});

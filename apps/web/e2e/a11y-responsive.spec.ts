import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { openOverview, ROLE_STATE } from "./helpers";

async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect(serious.map((v) => `${v.id}: ${v.nodes.length} node(s)`)).toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const viewports = [
  { name: "phone", width: 360, height: 780 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
];

test.describe("accessibility and responsive layout", () => {
  for (const vp of viewports) {
    test(`sign-in page at ${vp.name} (${vp.width}px)`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/login");
      await expectNoSeriousViolations(page);
      await expectNoHorizontalOverflow(page);
      if (process.env.SCREENSHOTS) {
        await page.screenshot({ path: `../../docs/screenshots/m1/login-${vp.name}.png`, fullPage: true });
      }
    });

    test(`overview at ${vp.name} (${vp.width}px)`, async ({ browser }) => {
      const context = await browser.newContext({
        storageState: ROLE_STATE["owner@demo.leadops.test"],
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await context.newPage();
      await openOverview(page);
      await expectNoSeriousViolations(page);
      await expectNoHorizontalOverflow(page);
      if (process.env.SCREENSHOTS) {
        await page.screenshot({ path: `../../docs/screenshots/m1/overview-${vp.name}.png`, fullPage: true });
      }
      await context.close();
    });
  }
});

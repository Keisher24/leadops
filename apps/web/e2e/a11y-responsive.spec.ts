import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { postSubmission, SLUG, submissionBody, uniqueEmail } from "./funnel-helpers";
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

// `SCREENSHOTS=1 pnpm test:e2e` refreshes the evidence images for the current milestone.
const SHOT_DIR = process.env.SCREENSHOTS_DIR ?? "m2";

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
        await page.screenshot({
          path: `../../docs/screenshots/${SHOT_DIR}/login-${vp.name}.png`,
          fullPage: true,
        });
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
        await page.screenshot({
          path: `../../docs/screenshots/${SHOT_DIR}/overview-${vp.name}.png`,
          fullPage: true,
        });
      }
      await context.close();
    });

    test(`funnel landing, questionnaire and thanks at ${vp.name} (${vp.width}px)`, async ({
      page,
      request,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const shot = (name: string) =>
        process.env.SCREENSHOTS
          ? page.screenshot({
              path: `../../docs/screenshots/${SHOT_DIR}/${name}-${vp.name}.png`,
              fullPage: true,
            })
          : Promise.resolve();

      await page.goto(`/f/${SLUG}`);
      await expectNoSeriousViolations(page);
      await expectNoHorizontalOverflow(page);
      await shot("landing");

      await page.goto(`/f/${SLUG}/apply`);
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByText("This field is required.").first()).toBeVisible();
      await expectNoSeriousViolations(page);
      await expectNoHorizontalOverflow(page);
      await shot("apply-errors");

      // Single-choice step (radio cards) is the densest layout.
      await page.getByLabel("Full name").fill("Axe Check");
      await page.getByLabel("Work email").fill(uniqueEmail("axe"));
      await page.getByLabel("Company name").fill("Axe Co (synthetic)");
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByRole("heading", { name: "Your business" })).toBeVisible();
      await expectNoSeriousViolations(page);
      await expectNoHorizontalOverflow(page);
      await shot("apply-business");
      await page.evaluate(() => sessionStorage.clear());

      const res = await postSubmission(request, submissionBody(uniqueEmail("axe")));
      const { receipt } = await res.json();
      await page.goto(receipt.confirmationPath);
      await expect(page.getByRole("heading", { name: "Your request is received" })).toBeVisible();
      await expectNoSeriousViolations(page);
      await expectNoHorizontalOverflow(page);
      await shot("thanks");
    });
  }
});

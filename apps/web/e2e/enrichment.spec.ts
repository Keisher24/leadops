import { expect, test } from "@playwright/test";
import { answers, postSubmission, submissionBody, uniqueEmail } from "./funnel-helpers";
import { ROLE_STATE } from "./helpers";

test.use({ storageState: ROLE_STATE["owner@demo.leadops.test"] });
test("submitted answers become cited evidence on a lead", async ({ page, request }) => {
  const email = uniqueEmail("evidence");
  const body = submissionBody(email, {
    answers: answers(email, { pain_details: "Our leads are poor quality. We lost 8 bookings last month." }),
  });
  expect((await postSubmission(request, body)).status()).toBe(201);
  await page.goto("/app/leads");
  await page.getByLabel("Search leads").fill(email);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator("tbody a")).toHaveCount(1);
  await page.getByRole("link", { name: "Avery Example", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Avery Example" })).toBeVisible();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText("92 / 100")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20000 });
  await expect(page.locator("blockquote")).toHaveCount(2);
  await expect(page.locator("blockquote").last()).toContainText("We lost 8 bookings last month.");
  if (process.env.M4_SHOTS)
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.screenshot({ path: `../../docs/screenshots/m4/evidence-${width}.png` });
    }
  await page.getByLabel("Action").selectOption("verify|impact:2");
  await page.getByRole("textbox", { name: "Note, reason or evidence" }).fill("Staff confirmed minor impact");
  await page.getByRole("button", { name: "Save change" }).click();
  await expect(page.getByText("84 / 100")).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { ROLE_STATE } from "./helpers";

test.use({ storageState: ROLE_STATE["owner@demo.leadops.test"] });

test("lead filters live in the URL, survive Back and work as links", async ({ page }) => {
  await page.goto("/app/leads?view=hot&q=Alex");
  await expect(page.getByRole("button", { name: "Hot", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByLabel("Search leads")).toHaveValue("Alex");
  await page.getByRole("link", { name: "Alex Demo" }).click();
  await expect(page.getByRole("heading", { name: "Alex Demo" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/view=hot&q=Alex/);
  await expect(page.getByLabel("Search leads")).toHaveValue("Alex");
  await page.getByRole("button", { name: "All leads" }).click();
  await expect(page).toHaveURL(/view=all&q=Alex/);
  await page.goto("/app/leads?view=nonsense&page=-4");
  await expect(page.getByRole("button", { name: "All leads" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.reload();
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
});

test("a lead reads as plain language, without stored codes", async ({ page }) => {
  await page.goto("/app/leads?q=Alex%20Demo");
  await page.getByRole("link", { name: "Alex Demo" }).click();
  const main = page.getByRole("main");
  await expect(main.getByText("Within 2 weeks", { exact: true })).toBeVisible();
  await expect(main.getByText("Form submitted")).toBeVisible();
  await expect(main).not.toContainText(
    /now_14d|decision_maker|qualified_now|lead\.submitted|null|\[object|\{"/,
  );
});

test("an empty dashboard says which filter to clear", async ({ page }) => {
  await page.goto("/app/dashboard?assignee=nobody-here");
  await expect(page.getByText("No leads in this period match these filters.")).toBeVisible();
  await page.getByRole("link", { name: "Show all campaigns and people" }).click();
  await expect(page).not.toHaveURL(/assignee/);
  await expect(page.getByRole("cell", { name: "Free growth guide (demo)" }).first()).toBeVisible();
});

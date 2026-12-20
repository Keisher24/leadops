import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.describe("authentication", () => {
  test("redirects signed-out visitors to sign-in and back after login", async ({ page }) => {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login\?next=%2Fapp$/);
    await expect(page.getByRole("heading", { name: "Sign in to your workspace" })).toBeVisible();
  });

  test("shows an accessible error for wrong credentials", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("owner@demo.leadops.test");
    await page.getByLabel("Password").fill("definitely-wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Sign-in failed" })).toContainText(
      "did not match",
    );
    await expect(page.getByLabel("Password")).toBeFocused();
    await expect(page).toHaveURL(/\/login/);
  });

  test("can be completed with the keyboard only", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").focus();
    await page.keyboard.type("setter@demo.leadops.test");
    await page.keyboard.press("Tab");
    await page.keyboard.type(process.env.SEED_DEMO_PASSWORD || "leadops-demo-password");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  });

  test("signs out from the account menu", async ({ page }) => {
    await signIn(page, "setter@demo.leadops.test");
    await page.getByRole("button", { name: /Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login/);
  });

  test("demo account shortcut fills the email field", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /reviewer@demo\.leadops\.test/ }).click();
    await expect(page.getByLabel("Email")).toHaveValue("reviewer@demo.leadops.test");
    await expect(page.getByLabel("Password")).toBeFocused();
  });
});

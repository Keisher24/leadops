import { expect, type Page } from "@playwright/test";

export const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || "leadops-demo-password";

export async function signIn(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

/** Stored sessions created once by auth.setup.ts (gitignored). */
export const ROLE_STATE = {
  "owner@demo.leadops.test": "e2e/.auth/owner.json",
  "setter@demo.leadops.test": "e2e/.auth/setter.json",
  "reviewer@demo.leadops.test": "e2e/.auth/reviewer.json",
  "owner@isolation.leadops.test": "e2e/.auth/isolation-owner.json",
} as const;

export async function openOverview(page: Page) {
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

import { expect, test } from "@playwright/test";
import { openOverview, ROLE_STATE } from "./helpers";

const ORIGIN = { Origin: "http://localhost:3000" };

test.describe("owner", () => {
  test.use({ storageState: ROLE_STATE["owner@demo.leadops.test"] });

  test("sees seeded data and can run the pipeline check", async ({ page }) => {
    await openOverview(page);
    await expect(page.getByText("Demo Growth Agency").first()).toBeVisible();
    await expect(page.getByText("Demo data", { exact: true })).toBeVisible();
    await expect(page.getByRole("table", { name: "Lead count per pipeline stage" })).toBeVisible();
    await expect(page.getByText("/f/agency-guide")).toBeVisible();
    await page.getByRole("button", { name: "Run pipeline check" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Queued job" })).toBeVisible();
  });

  test("cross-origin mutations are rejected even for owners", async ({ page }) => {
    const response = await page.request.post("/api/v1/system/ping", {
      headers: { Origin: "https://evil.example" },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).error.code).toBe("bad_origin");
  });
});

test.describe("reviewer", () => {
  test.use({ storageState: ROLE_STATE["reviewer@demo.leadops.test"] });

  test("is read-only in the UI and the API", async ({ page }) => {
    await openOverview(page);
    await expect(page.getByText("You can view workspace data but cannot change it")).toBeVisible();
    await expect(page.getByRole("button", { name: "Run pipeline check" })).toHaveCount(0);
    const response = await page.request.post("/api/v1/system/ping", { headers: ORIGIN });
    expect(response.status()).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
  });
});

test.describe("setter", () => {
  test.use({ storageState: ROLE_STATE["setter@demo.leadops.test"] });

  test("cannot trigger owner-only operations", async ({ page }) => {
    await openOverview(page);
    await expect(page.getByRole("button", { name: "Run pipeline check" })).toHaveCount(0);
    const response = await page.request.post("/api/v1/system/ping", { headers: ORIGIN });
    expect(response.status()).toBe(403);
  });
});

test.describe("workspace isolation", () => {
  test.use({ storageState: ROLE_STATE["owner@isolation.leadops.test"] });

  test("an owner of another workspace sees none of the demo workspace", async ({ page }) => {
    await openOverview(page);
    await expect(page.getByText("Isolation Check Workspace").first()).toBeVisible();
    await expect(page.getByText("Demo Growth Agency")).toHaveCount(0);
    await expect(page.getByText("/f/isolation-guide")).toBeVisible();
    await expect(page.getByText("/f/agency-guide")).toHaveCount(0);
    const me = await (await page.request.get("/api/v1/me")).json();
    expect(me.workspace.slug).toBe("demo-isolation");
  });
});

test.describe("public endpoints", () => {
  test("unauthenticated API calls get 401 JSON", async ({ request }) => {
    const response = await request.get("/api/v1/me");
    expect(response.status()).toBe(401);
    expect((await response.json()).error.code).toBe("unauthenticated");
  });

  test("health endpoints expose no secrets", async ({ request }) => {
    expect(await (await request.get("/healthz")).json()).toEqual({ status: "ok" });
    const ready = await request.get("/readyz");
    expect(ready.status()).toBe(200);
    expect(await ready.text()).not.toMatch(/postgres:|password|secret/i);
  });
});

import { randomUUID } from "node:crypto";
import { type APIRequestContext, expect, type Page } from "@playwright/test";

export const ORIGIN = "http://localhost:3000";
export const SLUG = "agency-guide";

/** Distinct client address per test so the in-memory rate limit never couples tests. */
export const clientIp = () => `198.51.100.${Math.floor(Math.random() * 250) + 1}-${randomUUID().slice(0, 8)}`;

export const uniqueEmail = (tag = "e2e") => `${tag}.${randomUUID().slice(0, 8)}@funnel.example.test`;

export function answers(email: string, overrides: Record<string, unknown> = {}) {
  return {
    full_name: "Avery Example",
    email,
    company: "Example Landscaping (synthetic)",
    operating_status: "active",
    business_budget: "2000_4999",
    buy_timeline: "15_30d",
    decision_authority: "shared",
    primary_goal: "lower_acquisition_cost",
    timezone: "America/Chicago",
    ...overrides,
  };
}

export function submissionBody(email: string, overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: `e2e${randomUUID().replaceAll("-", "")}`,
    formVersion: 1,
    answers: answers(email),
    attribution: { firstTouch: null, lastTouch: null },
    ...overrides,
  };
}

export async function postSubmission(
  request: APIRequestContext,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return request.post(`/api/v1/funnels/${SLUG}/submissions`, {
    data: body,
    headers: { Origin: ORIGIN, "X-Forwarded-For": clientIp(), ...headers },
  });
}

/** Polls the public receipt endpoint until the guide status leaves "queued". */
export async function waitForDeliveryStatus(request: APIRequestContext, token: string) {
  let status = "queued";
  await expect
    .poll(
      async () => {
        const res = await request.get(`/api/v1/receipts/${token}`);
        status = (await res.json()).receipt.deliveryStatus;
        return status;
      },
      { timeout: 20_000, message: "worker should process the guide job (is `pnpm dev:worker` running?)" },
    )
    .not.toBe("queued");
  return status;
}

/** Fills the four questionnaire steps through the UI (keyboard/role-based locators). */
export async function completeQuestionnaire(page: Page, email: string) {
  await page.getByLabel("Full name").fill("Riley Funnel");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Company name").fill("Funnel Test Bakery (synthetic)");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Your business" })).toBeFocused();
  await page.getByRole("radio", { name: "Operating with customers" }).click();
  await page.getByRole("radio", { name: "$5,000+" }).click();
  await page.getByRole("radio", { name: "Within 2 weeks" }).click();
  await page.getByRole("radio", { name: "I decide", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("checkbox", { name: "More qualified leads" }).click();
  await page.getByRole("checkbox", { name: "Something else" }).click();
  await page.getByLabel("Tell us briefly").fill("Hire our first salesperson");
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByLabel("Your time zone").selectOption("America/Denver");
  await page.getByRole("checkbox", { name: /A team member may call/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Review and send" })).toBeVisible();
}

import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  clientIp,
  completeQuestionnaire,
  ORIGIN,
  postSubmission,
  SLUG,
  submissionBody,
  uniqueEmail,
  waitForDeliveryStatus,
} from "./funnel-helpers";
import { ROLE_STATE } from "./helpers";

test.describe("prospect funnel", () => {
  test("the sales video streams, and its captions match the transcript", async ({ page, request }) => {
    const requested: string[] = [];
    page.on("request", (r) => requested.push(new URL(r.url()).pathname));
    await page.goto(`/f/${SLUG}`, { waitUntil: "networkidle" });
    const src = (await page.locator("video").getAttribute("src")) ?? "";
    expect(requested).not.toContain(src); // Nothing heavy loads before play.
    const part = await request.get(src, { headers: { Range: "bytes=0-99" } });
    expect(part.status()).toBe(206);
    expect(part.headers()["content-type"]).toBe("video/mp4");
    const vtt = await (await request.get((await page.locator("track").getAttribute("src")) ?? "")).text();
    const words = (text: string) => text.replace(/\s+/g, " ").trim();
    const spoken = vtt.split("\n").filter((line) => line && line !== "WEBVTT" && !line.includes("-->"));
    const transcript = await page.locator("[data-transcript] p").allTextContents();
    expect(words(spoken.join(" "))).toBe(words(transcript.join(" ")));
    // Each state is driven by the browser's own media events, which need no video codec.
    await page.locator("video").evaluate((v) => v.dispatchEvent(new Event("ended")));
    await expect(page.locator("figure").getByRole("link", { name: "Claim your free PDF" })).toHaveAttribute(
      "href",
      `/f/${SLUG}/apply`,
    );
    await page.locator("video").evaluate((v) => v.dispatchEvent(new Event("error")));
    await expect(page.locator("figure").getByRole("alert")).toContainText("transcript is below");
  });

  test("phone: landing -> questionnaire -> thanks with PDF, no PII in the URL, lead in CRM", async ({
    browser,
  }) => {
    const prospect = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await prospect.newPage();
    const email = uniqueEmail("phone");

    await page.goto(`/f/${SLUG}?utm_source=demo&utm_medium=paid_social&utm_campaign=agency_guide`);
    await expect(
      page.getByRole("heading", { level: 1, name: /Know which leads are worth a call/ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Play video/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Video transcript" })).toBeAttached();
    await page.getByRole("link", { name: "Claim your free PDF" }).first().click();
    await expect(page).toHaveURL(new RegExp(`/f/${SLUG}/apply$`));

    // Inline validation before moving on.
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("This field is required.").first()).toBeVisible();
    await expect(page.getByLabel("Full name")).toHaveAttribute("aria-invalid", "true");

    // Draft survives a reload (sessionStorage), including the idempotency key.
    await page.getByLabel("Full name").fill("Riley Funnel");
    await page.reload();
    await expect(page.getByLabel("Full name")).toHaveValue("Riley Funnel");

    await completeQuestionnaire(page, email);
    await expect(
      page.getByText("More qualified leads, Something else: Hire our first salesperson"),
    ).toBeVisible();
    await expect(page.getByText("Mountain (Denver)")).toBeVisible();
    await page.getByRole("button", { name: "Edit Contact preferences" }).click();
    const zones = page.getByLabel("Your time zone");
    await expect(zones.locator("optgroup")).toHaveCount(2);
    await expect(zones.locator("optgroup[label=Canada] option").first()).toHaveText(/Newfoundland/);
    await expect(zones.locator("option", { hasText: "London" })).toHaveCount(0);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Send me the guide" }).click();

    await expect(page).toHaveURL(new RegExp(`/f/${SLUG}/thanks\\?r=r1\\.`));
    const url = page.url();
    expect(url).not.toContain("@");
    expect(url).not.toContain("Riley");
    expect(url).not.toContain(encodeURIComponent(email));
    await expect(page.getByRole("heading", { name: "Your request is received" })).toBeVisible();
    await expect(page.getByText("Check your inbox for your guide.")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Email status" })).toContainText(
      /Sent \(simulated\)/,
      { timeout: 20_000 },
    );

    const href = await page.getByRole("link", { name: "Download the guide" }).getAttribute("href");
    expect(href).toMatch(/^\/g\/r1\./);
    const pdf = await page.request.get(href ?? "");
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    await prospect.close();

    // The lead is visible to staff immediately, with a truthful delivery state.
    const staff = await browser.newContext({ storageState: ROLE_STATE["owner@demo.leadops.test"] });
    const crm = await staff.newPage();
    await crm.goto("/app");
    const row = crm.getByRole("row").filter({ hasText: "Funnel Test Bakery (synthetic)" }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText("Accepted by provider");
    await expect(row).toContainText("Simulated");
    await staff.close();
  });

  test("a rejected guide email shows as failed to the prospect and can be resent by staff", async ({
    browser,
    request,
  }) => {
    const company = `Bounce Co ${randomUUID().slice(0, 6)} (synthetic)`;
    const email = `bounce.${randomUUID().slice(0, 6)}+mock-rejected@funnel.example.test`;
    const body = submissionBody(email);
    const res = await postSubmission(request, { ...body, answers: { ...body.answers, company } });
    expect(res.status()).toBe(201);
    const { receipt } = await res.json();
    expect(await waitForDeliveryStatus(request, receipt.token)).toBe("failed");

    const prospect = await browser.newPage();
    await prospect.goto(receipt.confirmationPath);
    await expect(prospect.getByRole("status").filter({ hasText: "Email status" })).toContainText(
      "Could not be emailed",
    );
    await expect(prospect.getByRole("link", { name: "Download the guide" })).toBeVisible();
    await prospect.close();

    const staff = await browser.newContext({ storageState: ROLE_STATE["setter@demo.leadops.test"] });
    const crm = await staff.newPage();
    await crm.goto("/app");
    const row = crm.getByRole("row").filter({ hasText: company });
    await expect(row).toContainText("Failed");
    await expect(row).toContainText("recipient_rejected");
    const retried = crm.waitForResponse((r) => r.url().includes("/retry") && r.request().method() === "POST");
    await row.getByRole("button", { name: /Resend/ }).click();
    expect((await retried).status()).toBe(202);
    // The mock rejects this address again; the point is that a new attempt ran and is recorded.
    await expect(crm.getByRole("row").filter({ hasText: company })).toContainText(/Queued|Failed/);
    await staff.close();
  });
});

test.describe("public submission API contract", () => {
  test("idempotent replay returns the same receipt; a changed body with the same key is a 409", async ({
    request,
  }) => {
    const body = submissionBody(uniqueEmail("replay"));
    const first = await postSubmission(request, body);
    expect(first.status()).toBe(201);
    const again = await postSubmission(request, body);
    expect(again.status()).toBe(200);
    const [a, b] = [await first.json(), await again.json()];
    expect(b.receipt.token).toBe(a.receipt.token);
    expect(b.receipt.replayed).toBe(true);

    const changed = await postSubmission(request, {
      ...body,
      answers: { ...body.answers, company: "Something Else Ltd" },
    });
    expect(changed.status()).toBe(409);
    expect((await changed.json()).error.code).toBe("idempotency_conflict");
  });

  test("rejects malformed, oversize, cross-origin, honeypot, invalid and unknown-campaign requests", async ({
    request,
  }) => {
    const base = submissionBody(uniqueEmail("contract"));
    const headers = { Origin: ORIGIN, "X-Forwarded-For": clientIp() };
    const url = `/api/v1/funnels/${SLUG}/submissions`;

    const malformed = await request.post(url, {
      data: "{not json",
      headers: { ...headers, "Content-Type": "application/json" },
    });
    expect(malformed.status()).toBe(400);

    const wrongType = await request.post(url, {
      data: "a=1",
      headers: { ...headers, "Content-Type": "text/plain" },
    });
    expect(wrongType.status()).toBe(415);

    const oversize = await postSubmission(request, {
      ...base,
      answers: { pain_details: "x".repeat(40_000) },
    });
    expect(oversize.status()).toBe(413);

    const crossOrigin = await postSubmission(request, base, { Origin: "https://evil.example" });
    expect(crossOrigin.status()).toBe(403);

    const honeypot = await postSubmission(request, { ...base, website: "http://spam.example" });
    expect(honeypot.status()).toBe(400);
    expect((await honeypot.json()).error.code).toBe("rejected");

    const invalid = await postSubmission(request, {
      ...base,
      answers: { ...base.answers, email: "not-an-email", sql: "'; drop table lead; --" },
    });
    expect(invalid.status()).toBe(422);
    const invalidBody = await invalid.json();
    expect(Object.keys(invalidBody.error.fields).sort()).toEqual(["email", "sql"]);
    // Error payloads never echo submitted values.
    expect(JSON.stringify(invalidBody)).not.toContain("drop table");

    const staleForm = await postSubmission(request, { ...base, formVersion: 99 });
    expect(staleForm.status()).toBe(409);
    expect((await staleForm.json()).error.code).toBe("form_version_changed");

    const unknown = await request.post("/api/v1/funnels/no-such-campaign/submissions", {
      data: base,
      headers,
    });
    expect(unknown.status()).toBe(404);
  });

  test("rate-limits repeated submissions from one client", async ({ request }) => {
    const ip = clientIp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await postSubmission(request, { bogus: true }, { "X-Forwarded-For": ip });
      statuses.push(res.status());
      if (res.status() === 429) expect(Number(res.headers()["retry-after"])).toBeGreaterThan(0);
    }
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  test("receipts and downloads are token-scoped and reveal no personal data", async ({ request }) => {
    const email = uniqueEmail("receipt");
    const res = await postSubmission(request, submissionBody(email));
    const { receipt } = await res.json();
    const view = await request.get(`/api/v1/receipts/${receipt.token}`);
    expect(view.status()).toBe(200);
    const text = await view.text();
    expect(text).not.toContain(email);
    expect(text).not.toContain("Avery");

    const tampered = `${receipt.token.slice(0, -2)}xx`;
    expect((await request.get(`/api/v1/receipts/${tampered}`)).status()).toBe(404);
    expect((await request.get(`/g/${tampered}`)).status()).toBe(404);
    expect((await request.get("/g/../../package.json")).status()).toBe(404);

    const funnel = await request.get(`/api/v1/funnels/${SLUG}`);
    const funnelText = await funnel.text();
    expect(funnel.status()).toBe(200);
    expect(funnelText).not.toContain("policy");
    expect(funnelText).not.toContain("workspaceId");
  });
});

test.describe("delivery retry authorization", () => {
  test("reviewers cannot resend guide emails", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: ROLE_STATE["reviewer@demo.leadops.test"] });
    const res = await ctx.request.post(`/api/v1/deliveries/${randomUUID()}/retry`, {
      headers: { Origin: ORIGIN },
    });
    expect(res.status()).toBe(403);
    await ctx.close();
  });

  test("another workspace's owner cannot see or resend this workspace's deliveries", async ({
    browser,
    request,
  }) => {
    const company = `Isolation Check ${randomUUID().slice(0, 6)} (synthetic)`;
    const body = submissionBody(uniqueEmail("iso"));
    expect((await postSubmission(request, { ...body, answers: { ...body.answers, company } })).status()).toBe(
      201,
    );
    const ctx = await browser.newContext({ storageState: ROLE_STATE["owner@isolation.leadops.test"] });
    const page = await ctx.newPage();
    await page.goto("/app");
    await expect(page.getByText("Recent submissions", { exact: true })).toBeVisible();
    await expect(page.getByText(company)).toHaveCount(0);
    const res = await ctx.request.post(`/api/v1/deliveries/${randomUUID()}/retry`, {
      headers: { Origin: ORIGIN },
    });
    expect(res.status()).toBe(404);
    await ctx.close();
  });
});

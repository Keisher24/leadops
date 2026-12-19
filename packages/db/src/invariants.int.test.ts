import { DEFAULT_FORM, DEFAULT_POLICY } from "@leadops/domain";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { recordAudit } from "./repositories/audit";
import { auditEvent, consentEvent, contact, formVersion, lead, submission, user, workspace } from "./schema";
import { createTestDb, truncateAll } from "./testing";

const { db, close } = createTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

async function makeWorkspace(slug: string) {
  const [ws] = await db.insert(workspace).values({ slug, name: slug }).returning();
  if (!ws) throw new Error("no workspace");
  return ws;
}

async function makeForm(workspaceId: string, status: "draft" | "published") {
  const [f] = await db
    .insert(formVersion)
    .values({
      workspaceId,
      formKey: DEFAULT_FORM.key,
      version: status === "draft" ? 2 : 1,
      status,
      definition: DEFAULT_FORM,
      publishedAt: status === "published" ? new Date() : null,
    })
    .returning();
  if (!f) throw new Error("no form");
  return f;
}

/** Drizzle wraps driver errors; the Postgres message lives on `cause`. */
async function rejection(promise: PromiseLike<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const e = error as { message?: string; cause?: { message?: string } };
    return `${e.message ?? ""} ${e.cause?.message ?? ""}`;
  }
  throw new Error("expected the database to reject the statement");
}

describe("published version immutability", () => {
  it("allows editing drafts", async () => {
    const ws = await makeWorkspace("w1");
    const draft = await makeForm(ws.id, "draft");
    await db
      .update(formVersion)
      .set({ definition: { ...DEFAULT_FORM, title: "Edited" } })
      .where(eq(formVersion.id, draft.id));
    const [row] = await db.select().from(formVersion).where(eq(formVersion.id, draft.id));
    expect((row?.definition as { title?: string } | undefined)?.title).toBe("Edited");
  });

  it("rejects edits, key changes and deletes of published versions", async () => {
    const ws = await makeWorkspace("w1");
    const published = await makeForm(ws.id, "published");
    expect(
      await rejection(
        db.update(formVersion).set({ definition: DEFAULT_POLICY }).where(eq(formVersion.id, published.id)),
      ),
    ).toContain("immutable");
    expect(
      await rejection(
        db.update(formVersion).set({ formKey: "other" }).where(eq(formVersion.id, published.id)),
      ),
    ).toContain("immutable");
    expect(await rejection(db.delete(formVersion).where(eq(formVersion.id, published.id)))).toContain(
      "cannot be deleted",
    );
  });

  it("allows retiring but not un-publishing", async () => {
    const ws = await makeWorkspace("w1");
    const published = await makeForm(ws.id, "published");
    await db.update(formVersion).set({ status: "retired" }).where(eq(formVersion.id, published.id));
    expect(
      await rejection(
        db
          .update(formVersion)
          .set({ status: "draft", publishedAt: null })
          .where(eq(formVersion.id, published.id)),
      ),
    ).toMatch(/immutable|invalid status/);
  });

  it("requires published_at exactly when not a draft", async () => {
    const ws = await makeWorkspace("w1");
    expect(
      await rejection(
        db
          .insert(formVersion)
          .values({ workspaceId: ws.id, formKey: "k", version: 1, status: "published", definition: {} }),
      ),
    ).toContain("published_at_ck");
  });
});

describe("tenant-scoped foreign keys", () => {
  it("rejects a lead that references another workspace's contact", async () => {
    const a = await makeWorkspace("a");
    const b = await makeWorkspace("b");
    const [c] = await db
      .insert(contact)
      .values({ workspaceId: a.id, fullName: "A", emailNormalized: "a@example.test" })
      .returning();
    if (!c) throw new Error("no contact");
    expect(
      await rejection(db.insert(lead).values({ workspaceId: b.id, contactId: c.id, source: "manual" })),
    ).toContain("lead_contact_fk");
    await db.insert(lead).values({ workspaceId: a.id, contactId: c.id, source: "manual" });
  });

  it("enforces one contact per normalized email per workspace, not globally", async () => {
    const a = await makeWorkspace("a");
    const b = await makeWorkspace("b");
    const values = { fullName: "Same", emailNormalized: "same@example.test" };
    await db.insert(contact).values({ ...values, workspaceId: a.id });
    await db.insert(contact).values({ ...values, workspaceId: b.id });
    expect(await rejection(db.insert(contact).values({ ...values, workspaceId: a.id }))).toContain(
      "contact_ws_email_uq",
    );
  });
});

describe("evidence and ledgers", () => {
  async function leadWithSubmission() {
    const ws = await makeWorkspace("w1");
    const form = await makeForm(ws.id, "published");
    const [c] = await db
      .insert(contact)
      .values({ workspaceId: ws.id, fullName: "C", emailNormalized: "c@example.test" })
      .returning();
    if (!c) throw new Error("no contact");
    const [l] = await db
      .insert(lead)
      .values({ workspaceId: ws.id, contactId: c.id, source: "web_form" })
      .returning();
    if (!l) throw new Error("no lead");
    const [s] = await db
      .insert(submission)
      .values({
        workspaceId: ws.id,
        leadId: l.id,
        formVersionId: form.id,
        source: "web_form",
        idempotencyKey: "k1",
        requestHash: "h1",
        answers: { business_budget: "5000_plus" },
        normalized: {},
      })
      .returning();
    if (!s) throw new Error("no submission");
    return { ws, form, c, l, s };
  }

  it("keeps raw submission answers immutable but lets normalized fields be re-derived", async () => {
    const { s } = await leadWithSubmission();
    expect(
      await rejection(
        db
          .update(submission)
          .set({ answers: { business_budget: "under_500" } })
          .where(eq(submission.id, s.id)),
      ),
    ).toContain("immutable");
    await db
      .update(submission)
      .set({ normalized: { email: "c@example.test" } })
      .where(eq(submission.id, s.id));
  });

  it("rejects a duplicate idempotency key in the same workspace", async () => {
    const { ws, form, l } = await leadWithSubmission();
    expect(
      await rejection(
        db.insert(submission).values({
          workspaceId: ws.id,
          leadId: l.id,
          formVersionId: form.id,
          source: "web_form",
          idempotencyKey: "k1",
          requestHash: "h2",
          answers: {},
          normalized: {},
        }),
      ),
    ).toContain("submission_idempotency_uq");
  });

  it("makes consent and audit ledgers append-only", async () => {
    const { ws, c, s } = await leadWithSubmission();
    const [ev] = await db
      .insert(consentEvent)
      .values({
        workspaceId: ws.id,
        contactId: c.id,
        purpose: "ai_calls",
        action: "grant",
        copyVersion: "v1",
        origin: "web_form",
        submissionId: s.id,
      })
      .returning();
    if (!ev) throw new Error("no consent");
    expect(
      await rejection(db.update(consentEvent).set({ action: "revoke" }).where(eq(consentEvent.id, ev.id))),
    ).toContain("append-only");
    await recordAudit(db, { workspaceId: ws.id, actorType: "system", action: "test", targetType: "lead" });
    expect(await rejection(db.update(auditEvent).set({ action: "tampered" }))).toContain("append-only");
  });

  it("still allows erasure cascades and FK set-null anonymization", async () => {
    const { ws, c, l, s } = await leadWithSubmission();
    await db.insert(user).values({ id: "u1", name: "U", email: "u1@example.test" });
    await db.insert(consentEvent).values({
      workspaceId: ws.id,
      contactId: c.id,
      purpose: "ai_calls",
      action: "grant",
      copyVersion: "v1",
      origin: "manual",
      submissionId: s.id,
      actorUserId: "u1",
    });
    await recordAudit(db, {
      workspaceId: ws.id,
      actorType: "user",
      actorUserId: "u1",
      action: "x",
      targetType: "lead",
    });
    await db.delete(user).where(eq(user.id, "u1"));
    await db.delete(lead).where(eq(lead.id, l.id)); // cascades submission -> consent.submission_id set null
    const [consent] = await db.select().from(consentEvent);
    expect(consent?.submissionId).toBeNull();
    expect(consent?.actorUserId).toBeNull();
    const [audit] = await db.select().from(auditEvent);
    expect(audit?.actorUserId).toBeNull();
    await db.delete(contact).where(eq(contact.id, c.id));
    expect((await db.execute(sql`select count(*)::int as n from consent_event`)).rows[0]).toEqual({ n: 0 });
  });
});

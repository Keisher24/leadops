import { randomUUID } from "node:crypto";
import { DEFAULT_FORM, DEFAULT_LEAD_MAGNET_ID, DEFAULT_POLICY, type Role } from "@leadops/domain";
import { META_FIXTURE_FORM, META_FIXTURE_MAP, META_FIXTURE_PAGE } from "@leadops/integrations";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import type { Database } from "./client";
import {
  account,
  activity,
  campaign,
  campaignVisit,
  consentEvent,
  contact,
  delivery,
  formVersion,
  lead,
  leadSourceMapping,
  membership,
  policyVersion,
  submission,
  user,
  workspace,
} from "./schema";
import { generateSeedLeads, type SeedLead, seedHistory } from "./seed-data";
import { assess } from "./services/crm";

export const DEMO_WORKSPACE_SLUG = "demo-agency";
export const ISOLATION_WORKSPACE_SLUG = "demo-isolation";
export const DEMO_CAMPAIGN_SLUG = "agency-guide";

export const DEMO_USERS: Array<{ email: string; name: string; role: Role; workspace: string }> = [
  {
    email: "owner@demo.leadops.test",
    name: "Olivia Owner (demo)",
    role: "owner",
    workspace: DEMO_WORKSPACE_SLUG,
  },
  {
    email: "setter@demo.leadops.test",
    name: "Sasha Setter (demo)",
    role: "setter",
    workspace: DEMO_WORKSPACE_SLUG,
  },
  {
    email: "reviewer@demo.leadops.test",
    name: "Riley Reviewer (demo)",
    role: "reviewer",
    workspace: DEMO_WORKSPACE_SLUG,
  },
  {
    email: "owner@isolation.leadops.test",
    name: "Isla Isolation (demo)",
    role: "owner",
    workspace: ISOLATION_WORKSPACE_SLUG,
  },
];

export interface SeedOptions {
  password: string;
  leadCount: number;
  isolationLeadCount?: number;
  anchor?: Date;
  rngSeed?: number;
}

export interface SeedResult {
  created: boolean;
  workspaces: Record<string, string>;
  leads: number;
}

/**
 * Seeds two synthetic workspaces (demo + isolation check). Idempotent: if the demo
 * workspace already exists nothing is written. Runs in one transaction.
 */
export async function seedDemoData(db: Database, options: SeedOptions): Promise<SeedResult> {
  const existing = await db
    .select({ id: workspace.id })
    .from(workspace)
    .where(eq(workspace.slug, DEMO_WORKSPACE_SLUG));
  if (existing[0]) {
    const all = await db.select({ id: workspace.id, slug: workspace.slug }).from(workspace);
    return { created: false, workspaces: Object.fromEntries(all.map((w) => [w.slug, w.id])), leads: 0 };
  }
  if (options.password.length < 12) throw new Error("demo password must be at least 12 characters");
  const passwordHash = await hashPassword(options.password);
  const anchor = options.anchor ?? new Date();

  return db.transaction(async (tx) => {
    const workspaces: Record<string, string> = {};
    for (const ws of [
      { slug: DEMO_WORKSPACE_SLUG, name: "Demo Growth Agency" },
      { slug: ISOLATION_WORKSPACE_SLUG, name: "Isolation Check Workspace" },
    ]) {
      const [row] = await tx
        .insert(workspace)
        .values({ ...ws, isDemo: true, timeZone: "America/New_York" })
        .returning({ id: workspace.id });
      if (!row) throw new Error("workspace insert failed");
      workspaces[ws.slug] = row.id;
    }

    const userIds: Record<string, string> = {};
    for (const u of DEMO_USERS) {
      const id = randomUUID();
      userIds[u.email] = id;
      await tx.insert(user).values({ id, name: u.name, email: u.email, emailVerified: true });
      // Better Auth email/password accounts: providerId "credential", accountId = user id.
      await tx.insert(account).values({
        id: randomUUID(),
        accountId: id,
        providerId: "credential",
        userId: id,
        password: passwordHash,
      });
      const workspaceId = workspaces[u.workspace];
      if (!workspaceId) throw new Error(`unknown workspace ${u.workspace}`);
      await tx.insert(membership).values({ workspaceId, userId: id, role: u.role });
    }

    let totalLeads = 0;
    const plan: Array<[string, string, number, string]> = [
      [DEMO_WORKSPACE_SLUG, DEMO_CAMPAIGN_SLUG, options.leadCount, "owner@demo.leadops.test"],
      [
        ISOLATION_WORKSPACE_SLUG,
        "isolation-guide",
        options.isolationLeadCount ?? 5,
        "owner@isolation.leadops.test",
      ],
    ];
    for (const [wsSlug, campaignSlug, count, ownerEmail] of plan) {
      const workspaceId = workspaces[wsSlug];
      if (!workspaceId) throw new Error(`unknown workspace ${wsSlug}`);
      const ownerId = userIds[ownerEmail] ?? null;
      const publishedAt = new Date(anchor.getTime() - 45 * 24 * 60 * 60 * 1000);
      const [form] = await tx
        .insert(formVersion)
        .values({
          workspaceId,
          formKey: DEFAULT_FORM.key,
          version: 1,
          status: "published",
          definition: DEFAULT_FORM,
          publishedAt,
          createdByUserId: ownerId,
        })
        .returning({ id: formVersion.id });
      const [policy] = await tx
        .insert(policyVersion)
        .values({
          workspaceId,
          policyKey: DEFAULT_POLICY.key,
          version: 1,
          status: "published",
          definition: DEFAULT_POLICY,
          publishedAt,
          createdByUserId: ownerId,
        })
        .returning({ id: policyVersion.id });
      if (!form || !policy) throw new Error("version insert failed");
      const [camp] = await tx
        .insert(campaign)
        .values({
          workspaceId,
          slug: campaignSlug,
          name: wsSlug === DEMO_WORKSPACE_SLUG ? "Free growth guide (demo)" : "Isolation guide (demo)",
          status: "published",
          formVersionId: form.id,
          policyVersionId: policy.id,
        })
        .returning({ id: campaign.id });
      if (!camp) throw new Error("campaign insert failed");

      const seedLeads = generateSeedLeads(
        count,
        (options.rngSeed ?? 20261219) + (wsSlug === DEMO_WORKSPACE_SLUG ? 0 : 1),
      );
      // Isolation workspace leads get distinct emails so cross-tenant leaks are detectable.
      const adjusted =
        wsSlug === DEMO_WORKSPACE_SLUG
          ? seedLeads
          : seedLeads.map((l, i) => ({
              ...l,
              persona: undefined,
              email: `isolated.${i}@isolation.example.test`,
              fullName: `Isolated Lead ${i + 1}`,
            }));
      const setterId = userIds["setter@demo.leadops.test"] ?? null;
      for (const [i, seedLead] of adjusted.entries()) {
        await insertSeedLead(tx, {
          workspaceId,
          campaignId: camp.id,
          formVersionId: form.id,
          seedLead,
          anchor,
          index: i,
          // Whoever works a lead owns it; new leads wait unassigned.
          assignedUserId:
            seedLead.stage === "new" ? null : wsSlug === DEMO_WORKSPACE_SLUG && i % 4 ? setterId : ownerId,
          copyVersion: "demo-consent-v1",
        });
      }
      totalLeads += adjusted.length;
      if (wsSlug === DEMO_WORKSPACE_SLUG) {
        await tx.insert(leadSourceMapping).values({
          workspaceId,
          campaignId: camp.id,
          provider: "meta",
          pageId: META_FIXTURE_PAGE,
          formId: META_FIXTURE_FORM,
          fieldMap: META_FIXTURE_MAP,
          offersGuide: true,
        });
      }
      // Synthetic visit totals, so the demo funnel has a denominator: 4-9 visits per lead.
      await tx.execute(sql`insert into ${campaignVisit} (workspace_id, campaign_id, day, visits)
        select ${workspaceId}, ${camp.id}, d.day, (sum(4 + d.minute % 6))::int
        from (select (created_at at time zone 'America/New_York')::date as day,
          extract(minute from created_at)::int as minute from lead where workspace_id = ${workspaceId}) d
        group by d.day`);
    }
    return { created: true, workspaces, leads: totalLeads };
  });
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function insertSeedLead(
  tx: Tx,
  input: {
    workspaceId: string;
    campaignId: string;
    formVersionId: string;
    seedLead: SeedLead;
    anchor: Date;
    index: number;
    assignedUserId: string | null;
    copyVersion: string;
  },
): Promise<void> {
  const { workspaceId, seedLead } = input;
  const createdAt = new Date(input.anchor.getTime() - seedLead.ageMinutes * 60_000);
  const [c] = await tx
    .insert(contact)
    .values({
      workspaceId,
      fullName: seedLead.fullName,
      emailNormalized: seedLead.email.toLowerCase(),
      phoneE164: seedLead.phoneE164,
      company: seedLead.company,
      timeZone: seedLead.timeZone,
      createdAt,
    })
    .returning({ id: contact.id });
  if (!c) throw new Error("contact insert failed");
  const [l] = await tx
    .insert(lead)
    .values({
      workspaceId,
      contactId: c.id,
      campaignId: input.campaignId,
      source: "web_form",
      stage: seedLead.stage,
      assignedUserId: input.assignedUserId,
      createdAt,
      updatedAt: createdAt,
    })
    .returning({ id: lead.id });
  if (!l) throw new Error("lead insert failed");
  const answers = {
    full_name: seedLead.fullName,
    email: seedLead.email,
    phone: seedLead.phoneE164,
    company: seedLead.company,
    timezone: seedLead.timeZone,
    contact_permissions: seedLead.consents.filter((p) => p !== "guide_delivery"),
    ...seedLead.answers,
  };
  const [s] = await tx
    .insert(submission)
    .values({
      workspaceId,
      leadId: l.id,
      formVersionId: input.formVersionId,
      source: "web_form",
      idempotencyKey: `seed-${l.id}`,
      requestHash: `seed-${l.id}`,
      answers,
      normalized: {
        email: seedLead.email.toLowerCase(),
        phoneE164: seedLead.phoneE164,
        timeZone: seedLead.timeZone,
      },
      attribution: { firstTouch: seedLead.attribution, lastTouch: seedLead.attribution },
      submittedAt: createdAt,
    })
    .returning({ id: submission.id });
  if (!s) throw new Error("submission insert failed");
  await assess(tx, workspaceId, l.id, s.id);
  // Seeded guide emails were "sent" by the mock adapter; label them simulated.
  await tx.insert(delivery).values({
    workspaceId,
    leadId: l.id,
    contactId: c.id,
    submissionId: s.id,
    artifact: DEFAULT_LEAD_MAGNET_ID,
    status: "accepted",
    provider: "mock-mail",
    providerMessageId: `seed-${s.id}`,
    simulated: true,
    acceptedAt: createdAt,
    createdAt,
    updatedAt: createdAt,
  });
  if (seedLead.consents.length > 0) {
    await tx.insert(consentEvent).values(
      seedLead.consents.map((purpose) => ({
        workspaceId,
        contactId: c.id,
        purpose,
        action: "grant" as const,
        copyVersion: input.copyVersion,
        origin: "web_form",
        submissionId: s.id,
        occurredAt: createdAt,
      })),
    );
  }
  await tx.insert(activity).values({
    workspaceId,
    leadId: l.id,
    type: "lead.submitted",
    actorType: "prospect",
    details: { source: "web_form", seeded: true, persona: seedLead.persona ?? null },
    occurredAt: createdAt,
  });
  const staff = { workspaceId, leadId: l.id, actorType: "user" as const, actorUserId: input.assignedUserId };
  const history = seedHistory(seedLead, input.index);
  if (history.length)
    await tx.insert(activity).values(
      history.map((e) => ({
        ...staff,
        type: e.type,
        note: e.note,
        details: { from: e.from, to: e.to, seeded: true },
        occurredAt: new Date(+createdAt + e.afterMinutes * 60_000),
      })),
    );
  if (seedLead.stage === "nurture") {
    // A mix of overdue and upcoming callbacks, on the hour.
    const due = new Date(input.anchor.getTime() + ((input.index % 4) - 1) * 86_400_000);
    due.setUTCMinutes(0, 0, 0);
    await tx.update(lead).set({ nextActionAt: due }).where(eq(lead.id, l.id));
    await tx.insert(activity).values({
      ...staff,
      type: "schedule",
      note: "Asked for a call back after their busy week.",
      details: {
        from: "contacted",
        to: "nurture",
        previous: null,
        due: due.toISOString(),
        zone: seedLead.timeZone,
        seeded: true,
      },
      occurredAt: new Date(+createdAt + Math.min(seedLead.ageMinutes * 0.6, 600) * 60_000),
    });
  }
}

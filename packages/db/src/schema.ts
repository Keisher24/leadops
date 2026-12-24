import type {
  Assessment,
  CallOutcome,
  CallStatus,
  CallToolResult,
  Segment,
  SourceFieldMap,
} from "@leadops/domain";
import { CONSENT_LEDGER_PURPOSES, DELIVERY_STATUSES, PIPELINE_STAGES, ROLES } from "@leadops/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ------------------------------------------------------------------------------------
 * Authentication (managed by Better Auth; field names follow its core schema).
 * ---------------------------------------------------------------------------------- */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/* ------------------------------------------------------------------------------------
 * Tenancy. Every business row carries workspace_id; child rows use composite foreign
 * keys (workspace_id, parent_id) so a row can never reference another workspace's data.
 * ---------------------------------------------------------------------------------- */

export const roleEnum = pgEnum("membership_role", ROLES);

export const workspace = pgTable("workspace", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  timeZone: text("time_zone").notNull().default("America/New_York"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

export const membership = pgTable(
  "membership",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("membership_workspace_user_uq").on(t.workspaceId, t.userId),
    index("membership_user_idx").on(t.userId),
  ],
);

/* ------------------------------------------------------------------------------------
 * Versioned configuration. Published versions are immutable (trigger in migrations).
 * ---------------------------------------------------------------------------------- */

export const versionStatusEnum = pgEnum("version_status", ["draft", "published", "retired"]);

export const formVersion = pgTable(
  "form_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    formKey: text("form_key").notNull(),
    version: integer("version").notNull(),
    status: versionStatusEnum("status").notNull().default("draft"),
    definition: jsonb("definition").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("form_version_key_uq").on(t.workspaceId, t.formKey, t.version),
    unique("form_version_ws_id_uq").on(t.workspaceId, t.id),
  ],
);

export const policyVersion = pgTable(
  "policy_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    policyKey: text("policy_key").notNull(),
    version: integer("version").notNull(),
    status: versionStatusEnum("status").notNull().default("draft"),
    definition: jsonb("definition").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("policy_version_key_uq").on(t.workspaceId, t.policyKey, t.version),
    unique("policy_version_ws_id_uq").on(t.workspaceId, t.id),
  ],
);

export const campaignStatusEnum = pgEnum("campaign_status", ["draft", "published", "archived"]);

export const campaign = pgTable(
  "campaign",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** Public URL slug (/f/[slug]); globally unique because the URL has no workspace. */
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    status: campaignStatusEnum("status").notNull().default("draft"),
    formVersionId: uuid("form_version_id").notNull(),
    policyVersionId: uuid("policy_version_id").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("campaign_ws_id_uq").on(t.workspaceId, t.id),
    foreignKey({
      name: "campaign_form_version_fk",
      columns: [t.workspaceId, t.formVersionId],
      foreignColumns: [formVersion.workspaceId, formVersion.id],
    }),
    foreignKey({
      name: "campaign_policy_version_fk",
      columns: [t.workspaceId, t.policyVersionId],
      foreignColumns: [policyVersion.workspaceId, policyVersion.id],
    }),
  ],
);

/* ------------------------------------------------------------------------------------
 * Contacts, leads and submissions.
 * ---------------------------------------------------------------------------------- */

export const contact = pgTable(
  "contact",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    emailNormalized: text("email_normalized").notNull(),
    phoneE164: text("phone_e164"),
    company: text("company"),
    timeZone: text("time_zone"),
    /** Set when inputs disagree about identity; never auto-merged. */
    suppressed: boolean("suppressed").notNull().default(false),
    identityConflict: boolean("identity_conflict").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("contact_ws_id_uq").on(t.workspaceId, t.id),
    unique("contact_ws_email_uq").on(t.workspaceId, t.emailNormalized),
    index("contact_ws_phone_idx").on(t.workspaceId, t.phoneE164),
  ],
);

export const stageEnum = pgEnum("pipeline_stage", PIPELINE_STAGES);
export const leadSourceEnum = pgEnum("lead_source", [
  "web_form",
  "manual",
  "csv_import",
  "meta_instant_form",
]);

export const lead = pgTable(
  "lead",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull(),
    campaignId: uuid("campaign_id"),
    source: leadSourceEnum("source").notNull(),
    stage: stageEnum("stage").notNull().default("new"),
    assignedUserId: text("assigned_user_id").references(() => user.id, { onDelete: "set null" }),
    enrichment: jsonb("enrichment").$type<import("@leadops/domain").Enrichment>(),
    assessment: jsonb("assessment").$type<Assessment>(),
    verified: jsonb("verified").$type<Record<string, string>>().notNull().default({}),
    overrideSegment: text("override_segment").$type<Segment>(),
    nextActionAt: timestamp("next_action_at", { withTimezone: true }),
    /** Optimistic concurrency version, incremented on every update. */
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("lead_ws_id_uq").on(t.workspaceId, t.id),
    foreignKey({
      name: "lead_contact_fk",
      columns: [t.workspaceId, t.contactId],
      foreignColumns: [contact.workspaceId, contact.id],
    }),
    foreignKey({
      name: "lead_campaign_fk",
      columns: [t.workspaceId, t.campaignId],
      foreignColumns: [campaign.workspaceId, campaign.id],
    }),
    index("lead_ws_stage_created_idx").on(t.workspaceId, t.stage, t.createdAt.desc(), t.id),
    index("lead_ws_next_action_idx").on(t.workspaceId, t.nextActionAt),
    index("lead_ws_created_idx").on(t.workspaceId, t.createdAt.desc(), t.id),
  ],
);

export const submission = pgTable(
  "submission",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull(),
    formVersionId: uuid("form_version_id").notNull(),
    source: leadSourceEnum("source").notNull(),
    /** Client-supplied key for safe network retries. */
    idempotencyKey: text("idempotency_key"),
    /** Source-system id (e.g. a native lead id) for cross-key dedupe. */
    externalId: text("external_id"),
    /** Hash of the canonical request body; same key + different hash => 409. */
    requestHash: text("request_hash").notNull(),
    /** Raw answers exactly as submitted (question id -> value). */
    answers: jsonb("answers").notNull(),
    /** Normalized fields derived from answers (email, phone, ...). */
    normalized: jsonb("normalized").notNull(),
    attribution: jsonb("attribution").notNull().default({}),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "submission_lead_fk",
      columns: [t.workspaceId, t.leadId],
      foreignColumns: [lead.workspaceId, lead.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "submission_form_version_fk",
      columns: [t.workspaceId, t.formVersionId],
      foreignColumns: [formVersion.workspaceId, formVersion.id],
    }),
    uniqueIndex("submission_idempotency_uq")
      .on(t.workspaceId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    uniqueIndex("submission_external_uq")
      .on(t.workspaceId, t.source, t.externalId)
      .where(sql`${t.externalId} is not null`),
    index("submission_lead_idx").on(t.workspaceId, t.leadId),
    unique("submission_ws_id_uq").on(t.workspaceId, t.id),
  ],
);

export const consentPurposeEnum = pgEnum("consent_purpose", CONSENT_LEDGER_PURPOSES);
export const consentActionEnum = pgEnum("consent_action", ["grant", "revoke"]);

/** Append-only consent ledger; current state is the latest event per purpose. */
export const consentEvent = pgTable(
  "consent_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull(),
    purpose: consentPurposeEnum("purpose").notNull(),
    action: consentActionEnum("action").notNull(),
    copyVersion: text("copy_version").notNull(),
    origin: text("origin").notNull(),
    submissionId: uuid("submission_id").references(() => submission.id, { onDelete: "set null" }),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "consent_contact_fk",
      columns: [t.workspaceId, t.contactId],
      foreignColumns: [contact.workspaceId, contact.id],
    }).onDelete("cascade"),
    index("consent_contact_purpose_idx").on(t.workspaceId, t.contactId, t.purpose, t.occurredAt.desc()),
  ],
);

export const actorTypeEnum = pgEnum("actor_type", ["user", "system", "prospect", "worker"]);

/** Lead timeline. `details` holds safe, structured fields only (no raw free text). */
export const activity = pgTable(
  "activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull(),
    note: text("note"),
    type: text("type").notNull(),
    actorType: actorTypeEnum("actor_type").notNull(),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    details: jsonb("details").notNull().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "activity_lead_fk",
      columns: [t.workspaceId, t.leadId],
      foreignColumns: [lead.workspaceId, lead.id],
    }).onDelete("cascade"),
    index("activity_lead_idx").on(t.workspaceId, t.leadId, t.occurredAt.desc()),
    index("activity_ws_time_idx").on(t.workspaceId, t.occurredAt),
  ],
);

/* ------------------------------------------------------------------------------------
 * Lead-magnet delivery. One row per (submission, artifact); the outbox job carries only
 * the delivery id. `status` is what we truthfully know: "accepted" means the provider
 * took the message, never that it reached the inbox.
 * ---------------------------------------------------------------------------------- */

export const deliveryStatusEnum = pgEnum("delivery_status", DELIVERY_STATUSES);
export const deliveryChannelEnum = pgEnum("delivery_channel", ["email"]);

export const delivery = pgTable(
  "delivery",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull(),
    contactId: uuid("contact_id").notNull(),
    submissionId: uuid("submission_id").notNull(),
    /** Lead-magnet identifier from the server-side catalogue (never a user-supplied URL). */
    artifact: text("artifact").notNull(),
    channel: deliveryChannelEnum("channel").notNull().default("email"),
    status: deliveryStatusEnum("status").notNull(),
    /** Incremented by a manual retry so the provider idempotency key changes. */
    sendGeneration: integer("send_generation").notNull().default(1),
    provider: text("provider"),
    providerMessageId: text("provider_message_id"),
    /** True when a mock adapter handled the send (no real email left the system). */
    simulated: boolean("simulated").notNull().default(false),
    /** Machine-readable error code only (no provider payloads or addresses). */
    lastErrorCode: text("last_error_code"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("delivery_ws_id_uq").on(t.workspaceId, t.id),
    unique("delivery_submission_artifact_uq").on(t.submissionId, t.artifact),
    foreignKey({
      name: "delivery_lead_fk",
      columns: [t.workspaceId, t.leadId],
      foreignColumns: [lead.workspaceId, lead.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "delivery_contact_fk",
      columns: [t.workspaceId, t.contactId],
      foreignColumns: [contact.workspaceId, contact.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "delivery_submission_fk",
      columns: [t.workspaceId, t.submissionId],
      foreignColumns: [submission.workspaceId, submission.id],
    }).onDelete("cascade"),
    index("delivery_contact_artifact_idx").on(t.workspaceId, t.contactId, t.artifact, t.createdAt.desc()),
    index("delivery_ws_created_idx").on(t.workspaceId, t.createdAt.desc()),
  ],
);

/* ------------------------------------------------------------------------------------
 * Reliability: transactional outbox, worker heartbeats and audit log.
 * ---------------------------------------------------------------------------------- */

export const jobStateEnum = pgEnum("job_state", ["pending", "running", "succeeded", "dead"]);

export const outboxJob = pgTable(
  "outbox_job",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
    queue: text("queue").notNull(),
    type: text("type").notNull(),
    /** References only (ids, versions); never raw PII or free text. */
    payload: jsonb("payload").notNull(),
    /** Optional producer key: one job per (type, dedupe_key). */
    dedupeKey: text("dedupe_key"),
    state: jobStateEnum("state").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(8),
    // Millisecond precision so DB-generated times compare correctly with JS Dates used
    // by claimers (a microsecond default could look "in the future" for up to 1 ms).
    runAt: timestamp("run_at", { withTimezone: true })
      .notNull()
      .default(sql`date_trunc('milliseconds', now())`),
    lockedBy: text("locked_by"),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastError: text("last_error"),
    correlationId: text("correlation_id").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("outbox_dedupe_uq").on(t.type, t.dedupeKey).where(sql`${t.dedupeKey} is not null`),
    index("outbox_pending_idx").on(t.queue, t.runAt).where(sql`${t.state} = 'pending'`),
    index("outbox_running_lease_idx").on(t.lockedUntil).where(sql`${t.state} = 'running'`),
    index("outbox_ws_state_idx").on(t.workspaceId, t.state),
  ],
);

export const workerHeartbeat = pgTable(
  "worker_heartbeat",
  {
    workerId: text("worker_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
    queues: text("queues").array().notNull(),
  },
  (t) => [primaryKey({ name: "worker_heartbeat_pk", columns: [t.workerId] })],
);

export const auditEvent = pgTable(
  "audit_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
    actorType: actorTypeEnum("actor_type").notNull(),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    correlationId: text("correlation_id"),
    details: jsonb("details").notNull().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_ws_time_idx").on(t.workspaceId, t.occurredAt.desc())],
);

export const booking = pgTable(
  "booking",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    leadId: uuid("lead_id").notNull(),
    leadVersion: integer("lead_version").notNull(),
    providerId: text("provider_id").notNull().unique(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    timeZone: text("time_zone").notNull(),
    confirmation: text("confirmation")
      .$type<"queued" | "simulated" | "withheld">()
      .notNull()
      .default("queued"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.workspaceId, t.leadId], foreignColumns: [lead.workspaceId, lead.id] }).onDelete(
      "cascade",
    ),
    unique("booking_slot").on(t.workspaceId, t.startsAt),
    unique("booking_request").on(t.workspaceId, t.leadId, t.leadVersion),
  ],
);

/* ------------------------------------------------------------------------------------
 * AI calls. One row per request, kept whatever happens to it. Events hold the transcript
 * and every tool request in order; both are deleted with the lead.
 * ---------------------------------------------------------------------------------- */

export const voiceCall = pgTable(
  "voice_call",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    leadId: uuid("lead_id").notNull(),
    status: text("status").$type<CallStatus>().notNull().default("requested"),
    outcome: text("outcome").$type<CallOutcome>(),
    /** Number at the time of the request, so a corrected number can be tried again. */
    toPhone: text("to_phone").notNull(),
    /** Simulator only: which practice lead answers. */
    scenario: text("scenario"),
    /** Approved to run outside calling hours. Only the simulator accepts this. */
    practice: boolean("practice").notNull().default(false),
    provider: text("provider"),
    providerCallId: text("provider_call_id"),
    simulated: boolean("simulated").notNull().default(false),
    requestedBy: text("requested_by").references(() => user.id, { onDelete: "set null" }),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    durationSeconds: integer("duration_seconds"),
    /** Machine-readable reason it was stopped, refused or failed. */
    reason: text("reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("voice_call_ws_id_uq").on(t.workspaceId, t.id),
    foreignKey({
      name: "voice_call_lead_fk",
      columns: [t.workspaceId, t.leadId],
      foreignColumns: [lead.workspaceId, lead.id],
    }).onDelete("cascade"),
    uniqueIndex("voice_call_open_uq")
      .on(t.workspaceId, t.leadId)
      .where(sql`${t.status} in ('requested', 'approved', 'in_progress', 'needs_review')`),
    index("voice_call_ws_created_idx").on(t.workspaceId, t.createdAt.desc()),
    index("voice_call_lead_idx").on(t.workspaceId, t.leadId, t.createdAt.desc()),
  ],
);

export const voiceCallEvent = pgTable(
  "voice_call_event",
  {
    workspaceId: uuid("workspace_id").notNull(),
    callId: uuid("call_id").notNull(),
    seq: integer("seq").notNull(),
    kind: text("kind").$type<"said" | "heard" | "tool">().notNull(),
    /** Seconds since the call was answered. */
    atSecond: integer("at_second").notNull().default(0),
    text: text("text"),
    /** Set for tools. A repeated id returns the first result instead of acting again. */
    toolId: text("tool_id"),
    tool: text("tool"),
    args: jsonb("args").$type<Record<string, unknown>>(),
    result: jsonb("result").$type<CallToolResult>(),
  },
  (t) => [
    primaryKey({ name: "voice_call_event_pk", columns: [t.callId, t.seq] }),
    unique("voice_call_event_tool_uq").on(t.callId, t.toolId),
    foreignKey({
      name: "voice_call_event_call_fk",
      columns: [t.workspaceId, t.callId],
      foreignColumns: [voiceCall.workspaceId, voiceCall.id],
    }).onDelete("cascade"),
  ],
);

/* ------------------------------------------------------------------------------------
 * Analytics: anonymous first-party visit totals. One row per campaign and workspace-local
 * day, with no visitor, address, user agent or URL stored.
 * ---------------------------------------------------------------------------------- */

export const campaignVisit = pgTable(
  "campaign_visit",
  {
    workspaceId: uuid("workspace_id").notNull(),
    campaignId: uuid("campaign_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    visits: integer("visits").notNull().default(0),
  },
  (t) => [
    primaryKey({ name: "campaign_visit_pk", columns: [t.campaignId, t.day] }),
    foreignKey({
      name: "campaign_visit_campaign_fk",
      columns: [t.workspaceId, t.campaignId],
      foreignColumns: [campaign.workspaceId, campaign.id],
    }).onDelete("cascade"),
    index("campaign_visit_ws_day_idx").on(t.workspaceId, t.day),
  ],
);

/* ------------------------------------------------------------------------------------
 * External lead sources. A mapping is the only thing that ties a provider page/form to a
 * workspace; webhook payloads can never choose a tenant themselves.
 * ---------------------------------------------------------------------------------- */

export const leadSourceMapping = pgTable(
  "lead_source_mapping",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    campaignId: uuid("campaign_id").notNull(),
    provider: text("provider").$type<"meta">().notNull(),
    pageId: text("page_id").notNull(),
    formId: text("form_id").notNull(),
    fieldMap: jsonb("field_map").$type<SourceFieldMap>().notNull(),
    /** True only when the native form itself offers the guide. */
    offersGuide: boolean("offers_guide").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    unique("lead_source_mapping_form_uq").on(t.provider, t.pageId, t.formId),
    foreignKey({
      name: "lead_source_mapping_campaign_fk",
      columns: [t.workspaceId, t.campaignId],
      foreignColumns: [campaign.workspaceId, campaign.id],
    }).onDelete("cascade"),
  ],
);

export const inboundEventStateEnum = pgEnum("inbound_event_state", [
  "received",
  "processed",
  "failed",
  /** Signed event for a page/form no workspace has mapped. Kept so no lead is lost silently. */
  "unmapped",
]);

export const inboundEvent = pgTable(
  "inbound_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").references(() => workspace.id, { onDelete: "cascade" }),
    mappingId: uuid("mapping_id").references(() => leadSourceMapping.id, { onDelete: "set null" }),
    provider: text("provider").$type<"meta">().notNull(),
    externalId: text("external_id").notNull(),
    /** Provider ids and event time only; contact details are fetched later and never stored here. */
    reference: jsonb("reference").$type<{ pageId: string; formId: string; createdTime: number }>().notNull(),
    state: inboundEventStateEnum("state").notNull().default("received"),
    /** Codes such as `option_unmapped:business_budget`; never submitted values. */
    issues: jsonb("issues").$type<string[]>().notNull().default([]),
    submissionId: uuid("submission_id").references(() => submission.id, { onDelete: "set null" }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    unique("inbound_event_external_uq").on(t.provider, t.externalId),
    index("inbound_event_ws_state_idx").on(t.workspaceId, t.state),
  ],
);

/* ------------------------------------------------------------------------------------
 * Background CSV import. Rows are staged with their validation result, then committed in
 * chunks by the worker. Staged values are cleared as soon as a row is settled.
 * ---------------------------------------------------------------------------------- */

export const importStateEnum = pgEnum("import_state", ["draft", "running", "completed"]);
export const importRowStateEnum = pgEnum("import_row_state", ["ready", "invalid", "duplicate", "imported"]);

export const importBatch = pgTable(
  "import_batch",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    campaignId: uuid("campaign_id").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    state: importStateEnum("state").notNull().default("draft"),
    totalRows: integer("total_rows").notNull(),
    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    unique("import_batch_ws_id_uq").on(t.workspaceId, t.id),
    foreignKey({
      name: "import_batch_campaign_fk",
      columns: [t.workspaceId, t.campaignId],
      foreignColumns: [campaign.workspaceId, campaign.id],
    }).onDelete("cascade"),
    index("import_batch_ws_created_idx").on(t.workspaceId, t.createdAt.desc()),
  ],
);

export const importRow = pgTable(
  "import_row",
  {
    workspaceId: uuid("workspace_id").notNull(),
    importId: uuid("import_id").notNull(),
    /** Line number in the file as a spreadsheet shows it (the header is row 1). */
    rowNumber: integer("row_number").notNull(),
    state: importRowStateEnum("state").notNull(),
    error: text("error"),
    data: jsonb("data").$type<Record<string, string>>(),
  },
  (t) => [
    primaryKey({ name: "import_row_pk", columns: [t.importId, t.rowNumber] }),
    foreignKey({
      name: "import_row_batch_fk",
      columns: [t.workspaceId, t.importId],
      foreignColumns: [importBatch.workspaceId, importBatch.id],
    }).onDelete("cascade"),
    index("import_row_state_idx").on(t.importId, t.state, t.rowNumber),
  ],
);

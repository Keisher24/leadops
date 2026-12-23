import { DEFAULT_FORM, mapSourceLead, sourceFieldMapSchema } from "@leadops/domain";
import { describe, expect, it, vi } from "vitest";
import { MetaGraphLeadSource, parseMetaLead } from "./meta-graph";
import { META_FIXTURE_FORM, META_FIXTURE_MAP, MockMetaLeadSource, metaFixture } from "./meta-mock";
import { metaChallenge, parseMetaEvents, signMetaPayload, verifyMetaSignature } from "./meta-webhook";

const secret = "test-app-secret-0123";
const ctx = { workspaceId: "w", action: "t", idempotencyKey: "k", timeoutMs: 200, correlationId: "c" };
const event = (value: string, field = "leadgen") =>
  `{"object":"page","entry":[{"id":1,"time":1,"changes":[{"field":"${field}","value":${value}}]}]}`;

describe("webhook boundary", () => {
  it("echoes the challenge only for the right token and mode", () => {
    const q = (o: Record<string, string>) =>
      new URLSearchParams({
        "hub.mode": "subscribe",
        "hub.challenge": "1158201444",
        "hub.verify_token": secret,
        ...o,
      });
    expect(metaChallenge(q({}), secret)).toBe("1158201444");
    expect(metaChallenge(q({ "hub.verify_token": "wrong" }), secret)).toBeNull();
    expect(metaChallenge(q({ "hub.mode": "other" }), secret)).toBeNull();
    expect(metaChallenge(q({ "hub.challenge": "<script>" }), secret)).toBeNull();
  });
  it("verifies the signature over exact bytes", () => {
    const body = Buffer.from('{"name":"Zoë"}');
    const signature = signMetaPayload(body, secret);
    expect(verifyMetaSignature(body, signature, secret)).toBe(true);
    expect(verifyMetaSignature(Buffer.from('{"name": "Zoë"}'), signature, secret)).toBe(false);
    expect(verifyMetaSignature(body, signature, "another-secret-value")).toBe(false);
    for (const bad of [null, "", "sha1=abc", signature.slice(0, -1)])
      expect(verifyMetaSignature(body, bad, secret)).toBe(false);
  });
  it("keeps ids beyond 2^53 exact, whether sent as numbers or strings", () => {
    const value =
      '{"leadgen_id":12345678901234567891,"page_id":"22","form_id": 33,"created_time":1440120384}';
    expect(parseMetaEvents(event(value))).toEqual({
      ok: true,
      events: [{ leadId: "12345678901234567891", pageId: "22", formId: "33", createdTime: 1440120384 }],
    });
  });
  it("ignores other fields and rejects malformed payloads", () => {
    expect(parseMetaEvents(event('{"x":1}', "feed"))).toEqual({ ok: true, events: [] });
    for (const bad of ["{", "[]", '{"object":"user","entry":[]}', event('{"leadgen_id":"../me"}')])
      expect(parseMetaEvents(bad)).toEqual({ ok: false });
  });
});

describe("graph client", () => {
  const client = (reply: () => Promise<Response>) => {
    const fetch = vi.fn((_url: URL | string | Request, _init?: RequestInit) => reply());
    return {
      fetch,
      source: new MetaGraphLeadSource({ accessToken: "token-secret", version: "v27.0", fetch }),
    };
  };
  it("reads the documented response shape", async () => {
    const { fetch, source } = client(async () => Response.json(metaFixture("900001123", 1440120384)));
    const out = await source.fetchLead(ctx, { leadId: "900001123" });
    expect(out).toMatchObject({
      kind: "success",
      value: { formId: META_FIXTURE_FORM, checkedConsents: ["team_follow_up"] },
    });
    const url = fetch.mock.calls[0]?.[0] as URL;
    expect(url.origin + url.pathname).toBe("https://graph.facebook.com/v27.0/900001123");
  });
  it("classifies failures and never exposes the token", async () => {
    const run = async (reply: () => Promise<Response>, leadId = "900001123") =>
      client(reply).source.fetchLead(ctx, { leadId });
    const cases: Array<[() => Promise<Response>, string]> = [
      [async () => new Response(null, { status: 429 }), "retryable"],
      [async () => new Response(null, { status: 503 }), "retryable"],
      [async () => Response.json({ error: { is_transient: true } }, { status: 400 }), "retryable"],
      [async () => Response.json({ error: { message: "bad" } }, { status: 400 }), "permanent"],
      [async () => Response.json({ id: "1" }), "permanent"],
      [async () => Promise.reject(new Error("failed https://x?access_token=token-secret")), "retryable"],
      [() => new Promise(() => {}), "retryable"],
    ];
    for (const [reply, kind] of cases) {
      const out = await run(reply);
      expect(out.kind).toBe(kind);
      expect(JSON.stringify(out)).not.toContain("token-secret");
    }
    expect(await run(async () => Response.json({}), "me/accounts")).toMatchObject({
      code: "invalid_lead_id",
    });
  });
});

describe("mapping", () => {
  const map = sourceFieldMapSchema.parse(META_FIXTURE_MAP);
  const mapped = (id: string) => {
    const lead = parseMetaLead(metaFixture(id, 1440120384));
    if (!lead) throw new Error("fixture");
    return mapSourceLead(DEFAULT_FORM, map, lead);
  };
  it("maps answers and only ticked, mapped permission", () => {
    expect(mapped("9000011")).toMatchObject({
      ok: true,
      answers: { business_budget: "2000_4999", contact_permissions: ["human_follow_up"] },
      consents: [{ purpose: "human_follow_up", copyVersion: "demo-meta-consent-v1" }],
      issues: [],
    });
    expect(mapped("9000021")).toMatchObject({ ok: true, consents: [] });
  });
  it("turns unknown options into unknowns and requires an email", () => {
    expect(mapped("9000031")).toMatchObject({
      ok: true,
      answers: { business_budget: null },
      issues: ["option_unmapped:business_budget"],
    });
    expect(mapped("9000041")).toEqual({ ok: false, issues: ["email_invalid"] });
  });
  it("keeps every mapped goal from a multiple-choice field and reports the rest", () => {
    const goal = {
      questionId: "primary_goal",
      options: { Leads: "more_qualified_leads", Ads: "launch_campaigns" },
    };
    const result = mapSourceLead(
      DEFAULT_FORM,
      { ...map, questions: { ...map.questions, main_goal: goal } },
      {
        externalId: "1",
        submittedAt: new Date(),
        campaignRef: null,
        fields: { full_name: ["A"], email: ["a@example.test"], main_goal: ["Ads", "Leads", "New option"] },
        checkedConsents: [],
      },
    );
    expect(result).toMatchObject({
      ok: true,
      answers: { primary_goal: ["more_qualified_leads", "launch_campaigns"] },
      issues: ["option_unmapped:primary_goal"],
    });
  });
  it("cannot be tricked into permission by a field or an unmapped checkbox", () => {
    const lead = {
      externalId: "1",
      submittedAt: new Date(),
      campaignRef: null,
      fields: { full_name: ["A"], email: ["a@example.test"], sneaky: ["ai_calls"], constructor: ["x"] },
      checkedConsents: ["marketing", "constructor"],
    };
    const result = mapSourceLead(
      DEFAULT_FORM,
      { ...map, questions: { ...map.questions, sneaky: { questionId: "contact_permissions" } } },
      lead,
    );
    expect(result).toMatchObject({ ok: true, consents: [], answers: { contact_permissions: [] } });
  });
  it("mock source is deterministic and reports failure scenarios", async () => {
    const source = new MockMetaLeadSource({ createdTime: () => 1440120384 });
    const get = (leadId: string) => source.fetchLead(ctx, { leadId });
    expect(await get("9000017")).toEqual(await get("9000017"));
    expect((await get("9000057")).kind).toBe("retryable");
    expect((await get("9000067")).kind).toBe("permanent");
    expect((await get("123")).kind).toBe("permanent");
  });
});

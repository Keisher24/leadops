import { describe, expect, it } from "vitest";
import {
  answerRows,
  attributionRows,
  eventChange,
  eventDue,
  eventLabel,
  isConsentMethod,
  sourceLabel,
} from "./labels";

describe("staff-facing labels", () => {
  it("shows answers in form order as option labels and skips blanks", () => {
    const rows = answerRows({
      buy_timeline: "now_14d",
      email: "a@example.test",
      phone: null,
      prior_attempts: "",
      contact_permissions: ["human_follow_up", "ai_calls"],
      old_question: "kept",
    });
    expect(rows.map((r) => `${r.label}: ${r.text}`)).toEqual([
      "Email: a@example.test",
      "Wants to start: Within 2 weeks",
      "Agreed to: team follow-up, AI calls",
      "Old question: kept",
    ]);
  });

  it("reads several goals, one older goal and a time zone in words", () => {
    const text = (answers: object) => answerRows(answers).map((r) => r.text);
    expect(text({ primary_goal: ["more_qualified_leads", "launch_campaigns"] })).toEqual([
      "More qualified leads, Launch paid campaigns",
    ]);
    expect(text({ primary_goal: "launch_campaigns", timezone: "America/Toronto" })).toEqual([
      "Launch paid campaigns",
      "Eastern (Toronto, Montreal)",
    ]);
    expect(text({ timezone: "America/Mexico_City" })).toEqual(["America/Mexico City"]);
  });

  it("describes a time zone change in words", () => {
    const change = { field: "timezone", from: null, to: "America/Vancouver" };
    expect(eventLabel("timezone")).toBe("Time zone set");
    expect(eventChange("timezone", change)).toBe("Time zone: Pacific (Vancouver)");
  });

  it("describes recorded permission in words", () => {
    const change = { field: "consent_method", from: null, to: "phone_call" };
    expect(eventLabel("permit")).toBe("Permission to contact recorded");
    expect(eventChange("permit", change)).toBe("How they agreed: On a phone call");
    expect(eventChange("revoke", {})).toBeNull();
    expect(isConsentMethod("phone_call")).toBe(true);
    expect(isConsentMethod("constructor")).toBe(false);
  });

  it("says when no permission was given and keeps values the form does not know", () => {
    expect(answerRows({ contact_permissions: [] })[0]?.text).toBe("Nothing");
    expect(answerRows({ business_budget: "9_new_band" })[0]?.text).toBe("9_new_band");
    expect(answerRows(null)).toEqual([]);
  });

  it("collapses identical campaign links and reads native ads", () => {
    const touch = { utm_source: "demo", utm_medium: "paid_social", landingPath: "/f/x" };
    expect(attributionRows({ firstTouch: touch, lastTouch: touch })).toEqual([
      { id: "last", label: "Campaign link", text: "demo / paid_social" },
    ]);
    expect(attributionRows({ native: { provider: "meta", adId: "9" } })[0]?.text).toBe("9");
    expect(attributionRows({ firstTouch: null, lastTouch: null })).toEqual([]);
  });

  it("describes changes without exposing codes or user ids", () => {
    expect(eventChange("booked", { from: "contacted", to: "booked" })).toBe("Contacted → Call booked");
    expect(eventChange("override", { from: "review", to: "automatic" })).toBe("Needs review → Automatic");
    expect(eventChange("verify", { field: "business_budget", from: null, to: "5000_plus" })).toBe(
      "Budget: $5,000+",
    );
    expect(eventChange("verify", { field: "impact", from: null, to: "2" })).toBe("Business impact: 2");
    expect(eventChange("assign", { from: null, to: "0b1c" })).toBeNull();
    expect(eventChange("schedule", { from: "nurture", to: "nurture" })).toBeNull();
    expect(eventDue({ due: "2026-01-02T03:00:00Z" })?.getUTCHours()).toBe(3);
    expect(eventDue({ due: "soon" }) ?? eventDue(null)).toBeNull();
    expect(eventLabel("lead.submitted")).toBe("Form submitted");
    expect(eventLabel("some.new_event")).toBe("Some new event");
    expect(sourceLabel("meta_instant_form")).toBe("Meta lead form");
  });
});

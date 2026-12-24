import { describe, expect, it } from "vitest";
import { callToolSchemas, isClearYes, isOptOut } from "./voice";

describe("opt-out detection", () => {
  it.each([
    "Stop calling me.",
    "Please don't call this number again",
    "Don’t ever call me",
    "take me off your list",
    "Remove my number please",
    "I want to opt out",
    "Leave us alone!",
    "Yes, but never contact me again",
  ])("stops for %j", (text) => expect(isOptOut(text)).toBe(true));
  it.each([
    "Don't call me right now, I'm driving",
    "Don't call before 10",
    "I'll call you back",
    "We stopped running ads",
    "I'm not interested",
    "Our leads never call back",
    "Most customers don't call us back",
  ])("does not treat %j as an opt-out", (text) => expect(isOptOut(text)).toBe(false));
});

describe("clear yes", () => {
  it.each(["Yes", "Yep, book it.", "Sounds good", "Yes, no problem", "Okay, go ahead"])(
    "accepts %j",
    (text) => expect(isClearYes(text)).toBe(true),
  );
  it.each([
    "Yes, but can we do Friday?",
    "Yeah, maybe",
    "I think so",
    "No",
    "Sure, if my partner agrees",
    "Okay, who is this?",
    "That's not okay",
    "Hmm",
    "",
    "Yes, actually wait",
  ])("does not accept %j", (text) => expect(isClearYes(text)).toBe(false));
});

it("accepts only offered options and known fields in tool requests", () => {
  const answer = { question: "business_budget", value: "5000_plus", quote: "about 6k" };
  expect(callToolSchemas.record_answer.safeParse(answer).success).toBe(true);
  for (const bad of [{ value: "unsure" }, { value: "a lot" }, { question: "email" }, { leadId: "x" }])
    expect(callToolSchemas.record_answer.safeParse({ ...answer, ...bad }).success).toBe(false);
});

import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import {
  CONSENT_PURPOSES,
  type ConsentPurpose,
  type FormDefinition,
  isSelect,
  type Question,
} from "./form-schema";
import { timeZoneGroups } from "./time-zones";

/**
 * Server- and client-side answer validation driven by a published form version.
 * The same function powers inline errors in the browser and the authoritative check
 * in the ingest API, so the rules cannot drift apart.
 */

export interface PhoneAnswer {
  country: string;
  number: string;
}

export type RawAnswers = Record<string, unknown>;
export type CleanAnswer = string | string[] | null;
export type CleanAnswers = Record<string, CleanAnswer>;

export interface NormalizedContact {
  fullName: string;
  email: string;
  phoneE164: string | null;
  company: string | null;
  timeZone: string | null;
  consents: ConsentPurpose[];
}

export type AnswerErrors = Record<string, string>;

export type AnswerValidation =
  { ok: true; answers: CleanAnswers; normalized: NormalizedContact } | { ok: false; errors: AnswerErrors };

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
// Strip NUL and other C0 controls except tab and newline; normalize line endings.
// biome-ignore lint/suspicious/noControlCharactersInRegex: intentionally matching control characters
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function cleanText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
}

export function isValidTimeZoneName(value: string): boolean {
  if (!value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Key for the free-text "other" companion of a select question that allows it. */
export const otherKey = (questionId: string) => `${questionId}_other`;

function isBlank(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") {
    const phone = value as Partial<PhoneAnswer>;
    return !phone.number || String(phone.number).trim() === "";
  }
  return false;
}

type FieldResult = { ok: true; value: CleanAnswer; extra?: [string, string] } | { ok: false; error: string };

function validateQuestion(q: Question, raw: unknown, all: RawAnswers): FieldResult {
  if (q.type !== "consent" && isBlank(raw)) {
    return q.required ? { ok: false, error: "This field is required." } : { ok: true, value: null };
  }
  switch (q.type) {
    case "text": {
      if (typeof raw !== "string") return { ok: false, error: "Enter text." };
      const value = cleanText(raw);
      if (value.length > q.maxLength) return { ok: false, error: `Use ${q.maxLength} characters or fewer.` };
      return { ok: true, value };
    }
    case "long_text": {
      if (typeof raw !== "string") return { ok: false, error: "Enter text." };
      const value = cleanText(raw);
      if (q.minLength && value.length < q.minLength) {
        return {
          ok: false,
          error: `Add a little more detail (at least ${q.minLength} characters), or leave it blank.`,
        };
      }
      if (value.length > q.maxLength) return { ok: false, error: `Use ${q.maxLength} characters or fewer.` };
      return { ok: true, value };
    }
    case "email": {
      if (typeof raw !== "string") return { ok: false, error: "Enter an email address." };
      const value = cleanText(raw).toLowerCase();
      if (value.length > 254 || !EMAIL.test(value))
        return { ok: false, error: "Enter a valid email address." };
      return { ok: true, value };
    }
    case "phone": {
      let parsed: ReturnType<typeof parsePhoneNumberFromString>;
      if (typeof raw === "string") {
        parsed = parsePhoneNumberFromString(cleanText(raw));
      } else if (raw && typeof raw === "object") {
        const { country, number } = raw as Partial<PhoneAnswer>;
        if (typeof number !== "string" || (country !== undefined && typeof country !== "string")) {
          return { ok: false, error: "Enter a valid phone number." };
        }
        const cc = country && /^[A-Z]{2}$/.test(country) ? country : undefined;
        parsed = parsePhoneNumberFromString(
          cleanText(number),
          cc as Parameters<typeof parsePhoneNumberFromString>[1],
        );
      } else {
        return { ok: false, error: "Enter a valid phone number." };
      }
      if (!parsed?.isValid()) return { ok: false, error: "Enter a valid phone number, including area code." };
      return { ok: true, value: parsed.number };
    }
    case "timezone": {
      if (typeof raw !== "string" || !isValidTimeZoneName(raw.trim()))
        return { ok: false, error: "Choose a valid time zone." };
      const zone = raw.trim();
      if (q.countries && !timeZoneGroups(q.countries).some((g) => g.zones.some((z) => z.value === zone)))
        return { ok: false, error: "Choose a time zone from the list." };
      return { ok: true, value: zone };
    }
    case "single_select":
    case "multi_select": {
      const many = q.type === "multi_select";
      // A lone value counts as a list of one, so older clients keep working.
      const chosen: unknown[] = many && Array.isArray(raw) ? [...new Set(raw)] : [raw];
      if (!chosen.every((v) => typeof v === "string" && q.options.some((o) => o.value === v))) {
        return { ok: false, error: many ? "Choose from the options." : "Choose one of the options." };
      }
      // Form order, so the same choices are always stored the same way.
      const value = many ? q.options.map((o) => o.value).filter((v) => chosen.includes(v)) : (raw as string);
      if (q.allowOther && chosen.includes("other")) {
        const other = all[otherKey(q.id)];
        const text = typeof other === "string" ? cleanText(other) : "";
        if (!text) return { ok: false, error: "Tell us briefly what you have in mind." };
        if (text.length > 200) return { ok: false, error: "Use 200 characters or fewer." };
        return { ok: true, value, extra: [otherKey(q.id), text] };
      }
      return { ok: true, value };
    }
    case "consent": {
      if (raw === undefined || raw === null) return { ok: true, value: [] };
      if (!Array.isArray(raw) || raw.some((p) => typeof p !== "string")) {
        return { ok: false, error: "Invalid choice." };
      }
      const allowed = new Set<string>(q.purposes.map((p) => p.purpose));
      const unique = [...new Set(raw as string[])];
      if (unique.some((p) => !allowed.has(p))) return { ok: false, error: "Invalid choice." };
      return { ok: true, value: unique };
    }
  }
}

/** Validates only the given questions (used for per-step inline validation). */
export function validateQuestions(
  form: FormDefinition,
  raw: RawAnswers,
  questionIds: string[],
): AnswerErrors {
  const errors: AnswerErrors = {};
  for (const id of questionIds) {
    const q = form.questions.find((question) => question.id === id);
    if (!q) continue;
    const result = validateQuestion(q, raw[id], raw);
    if (!result.ok) errors[id] = result.error;
  }
  return errors;
}

export function stepQuestionIds(form: FormDefinition, stepId: string): string[] {
  return form.steps.find((s) => s.id === stepId)?.questionIds ?? [];
}

/**
 * Full validation of a submission. Rejects unknown keys, returns cleaned answers (the
 * stored "raw" record) and normalized contact fields. Free text is treated purely as
 * data: instruction-like content is accepted and never interpreted.
 */
export function validateSubmission(form: FormDefinition, raw: RawAnswers): AnswerValidation {
  const errors: AnswerErrors = {};
  const known = new Set(form.questions.map((q) => q.id));
  for (const q of form.questions) if (isSelect(q) && q.allowOther) known.add(otherKey(q.id));
  for (const key of Object.keys(raw)) if (!known.has(key)) errors[key] = "Unknown question.";

  const answers: CleanAnswers = {};
  for (const q of form.questions) {
    const result = validateQuestion(q, raw[q.id], raw);
    if (!result.ok) {
      errors[q.id] = result.error;
      continue;
    }
    answers[q.id] = result.value;
    if (result.extra) answers[result.extra[0]] = result.extra[1];
  }

  const emailQ = form.questions.find((q) => q.type === "email");
  const nameQ = form.questions.find((q) => q.id === "full_name");
  if (!emailQ || !nameQ) errors._form = "This form cannot accept submissions (missing contact fields).";
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const byType = (type: Question["type"]) => form.questions.find((q) => q.type === type)?.id;
  const value = (id: string | undefined) => (id ? answers[id] : null);
  const str = (v: CleanAnswer | undefined) => (typeof v === "string" ? v : null);
  const consents = value(byType("consent"));
  return {
    ok: true,
    answers,
    normalized: {
      fullName: str(value("full_name")) ?? "",
      email: str(value(emailQ?.id)) ?? "",
      phoneE164: str(value(byType("phone"))),
      company: str(value("company")),
      timeZone: str(value(byType("timezone"))),
      consents: (Array.isArray(consents) ? consents : []).filter((p): p is ConsentPurpose =>
        (CONSENT_PURPOSES as readonly string[]).includes(p),
      ),
    },
  };
}

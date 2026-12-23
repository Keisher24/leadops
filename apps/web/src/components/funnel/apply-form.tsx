"use client";

import {
  type FormDefinition,
  getQuestion,
  isSelect,
  otherKey,
  type PhoneCountry,
  stepQuestionIds,
  timeZoneGroups,
  timeZoneLabel,
  validateQuestions,
} from "@leadops/domain";
import { AlertCircle, ArrowLeft, ArrowRight, Loader2, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Progress } from "@/components/ui/progress";
import { captureAttribution } from "@/lib/attribution-client";
import { type AnswerState, type AnswerValue, QuestionField } from "./question-field";

interface Props {
  slug: string;
  formVersion: number;
  form: FormDefinition;
  phoneCountries: PhoneCountry[];
}

interface Draft {
  v: 1;
  idempotencyKey: string;
  step: number;
  answers: AnswerState;
}

type SubmitState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "error"; title: string; message: string; retryable: boolean };

const newKey = () => crypto.randomUUID().replaceAll("-", "");

function detectTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function detectCountry(): string {
  const region = navigator.language.split("-")[1]?.toUpperCase();
  return region && /^[A-Z]{2}$/.test(region) ? region : "US";
}

/** Builds the request answers: only known ids, blank phone omitted, "other" text only when chosen. */
function toPayload(form: FormDefinition, answers: AnswerState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const q of form.questions) {
    const v = answers[q.id];
    if (v === undefined) continue;
    if (q.type === "phone") {
      if (typeof v === "object" && !Array.isArray(v) && v.number.trim()) out[q.id] = v;
      continue;
    }
    out[q.id] = v;
    if (isSelect(q) && q.allowOther && [v].flat().includes("other"))
      out[otherKey(q.id)] = answers[otherKey(q.id)] ?? "";
  }
  return out;
}

function displayValue(form: FormDefinition, id: string, value: AnswerValue, answers: AnswerState): string {
  const q = getQuestion(form, id);
  if (!q || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
    return q?.type === "consent" ? "No follow-up" : "Not answered";
  }
  switch (q.type) {
    case "single_select":
    case "multi_select": {
      const other = answers[otherKey(id)];
      return q.options
        .filter((o) => [value].flat().includes(o.value))
        .map((o) =>
          o.value === "other" && typeof other === "string" && other ? `${o.label}: ${other}` : o.label,
        )
        .join(", ");
    }
    case "consent":
      return q.purposes
        .filter((p) => Array.isArray(value) && value.includes(p.purpose))
        .map((p) => p.label)
        .join(" · ");
    case "phone":
      return typeof value === "object" && !Array.isArray(value) && value.number.trim()
        ? `${value.country} ${value.number}`
        : "Not answered";
    case "timezone":
      return timeZoneLabel(String(value));
    default:
      return String(value);
  }
}

export function ApplyForm({ slug, formVersion, form, phoneCountries }: Props) {
  const router = useRouter();
  const storageKey = `leadops:apply:${slug}:v${formVersion}`;
  const reviewStep = form.steps.length;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submit, setSubmit] = useState<SubmitState>({ kind: "idle" });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const countries = useMemo(() => {
    let names: Intl.DisplayNames | undefined;
    try {
      names = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      names = undefined;
    }
    return phoneCountries
      .map((c) => ({ ...c, name: names?.of(c.code) ?? c.code }))
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [phoneCountries]);
  const timeZones = useMemo(() => {
    const question = form.questions.find((q) => q.type === "timezone");
    if (question?.countries) return timeZoneGroups(question.countries);
    let all = ["UTC"];
    try {
      all = Intl.supportedValuesOf("timeZone");
    } catch {}
    return [{ name: "All time zones", zones: all.map((z) => ({ value: z, label: z.replaceAll("_", " ") })) }];
  }, [form]);

  // Restore the in-progress draft (same tab only) or start a new one.
  useEffect(() => {
    captureAttribution(slug);
    let restored: Draft | null = null;
    try {
      const raw = sessionStorage.getItem(storageKey);
      const parsed = raw ? (JSON.parse(raw) as Draft) : null;
      if (parsed?.v === 1 && typeof parsed.idempotencyKey === "string") restored = parsed;
    } catch {
      restored = null;
    }
    const tz = detectTimeZone();
    const country = detectCountry();
    setDraft(
      restored ?? {
        v: 1,
        idempotencyKey: newKey(),
        step: 0,
        answers: {
          ...(tz && timeZones.some((g) => g.zones.some((z) => z.value === tz)) ? { timezone: tz } : {}),
          phone: { country, number: "" },
        },
      },
    );
  }, [slug, storageKey, timeZones]);

  useEffect(() => {
    if (!draft) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // Best effort: the form still works without persistence.
    }
  }, [draft, storageKey]);

  // Move focus to the step heading on step changes (not on first load).
  const step = draft?.step ?? 0;
  const ready = draft !== null;
  useEffect(() => {
    if (!ready) return;
    void step;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step, ready]);

  if (!draft) {
    return (
      <div className="flex min-h-80 items-center justify-center text-sm text-muted-foreground" role="status">
        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
        Loading the form…
      </div>
    );
  }

  const total = form.steps.length + 1;
  const isReview = draft.step === reviewStep;
  const current = form.steps[draft.step];
  const title = isReview ? "Review and send" : (current?.title ?? "");

  const update = (id: string, value: AnswerValue) => {
    setDraft((d) => (d ? { ...d, answers: { ...d.answers, [id]: value } } : d));
    if (errors[id]) setErrors(({ [id]: _removed, ...rest }) => rest);
  };
  const goTo = (n: number) => setDraft((d) => (d ? { ...d, step: n } : d));

  const next = () => {
    if (!current) return;
    const stepErrors = validateQuestions(
      form,
      toPayload(form, draft.answers),
      stepQuestionIds(form, current.id),
    );
    setErrors(stepErrors);
    if (Object.keys(stepErrors).length > 0) {
      const first = Object.keys(stepErrors)[0];
      document.getElementById(`q-${first}`)?.focus();
      return;
    }
    goTo(draft.step + 1);
  };

  async function send() {
    if (!draft) return;
    setSubmit({ kind: "submitting" });
    let response: Response;
    try {
      response = await fetch(`/api/v1/funnels/${encodeURIComponent(slug)}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: draft.idempotencyKey,
          formVersion,
          answers: toPayload(form, draft.answers),
          attribution: captureAttribution(slug),
          website: (document.getElementById("website") as HTMLInputElement | null)?.value ?? "",
        }),
      });
    } catch {
      // Network failure: the same idempotency key makes a retry safe (no duplicate lead or email).
      setSubmit({
        kind: "error",
        title: "We couldn't reach the server",
        message:
          "Check your connection and try again. Your answers are saved, and retrying will not send twice.",
        retryable: true,
      });
      return;
    }

    const body = (await response.json().catch(() => ({}))) as {
      receipt?: { confirmationPath: string };
      error?: { code: string; message: string; fields?: Record<string, string> };
    };
    if (response.ok && body.receipt) {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      router.replace(body.receipt.confirmationPath as never);
      return;
    }

    const code = body.error?.code;
    if (response.status === 422 && body.error?.fields) {
      const fields = body.error.fields;
      setErrors(fields);
      const stepIndex = form.steps.findIndex((s) => s.questionIds.some((id) => fields[id]));
      setSubmit({ kind: "idle" });
      if (stepIndex >= 0) goTo(stepIndex);
      return;
    }
    if (code === "idempotency_conflict") {
      // An earlier attempt with different answers was already accepted; start a fresh request.
      setDraft((d) => (d ? { ...d, idempotencyKey: newKey() } : d));
      setSubmit({
        kind: "error",
        title: "Please send again",
        message:
          "Your answers changed after an earlier attempt was received. Send again to submit the updated answers.",
        retryable: true,
      });
      return;
    }
    setSubmit({
      kind: "error",
      title:
        response.status === 429
          ? "Too many attempts"
          : code === "form_version_changed"
            ? "This form was updated"
            : "Something went wrong",
      message:
        code === "form_version_changed"
          ? "Please reload the page to get the latest questions."
          : (body.error?.message ?? "Please try again in a moment."),
      retryable: response.status >= 500 || response.status === 429,
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Progress
          value={((draft.step + 1) / total) * 100}
          aria-label={`Step ${draft.step + 1} of ${total}`}
        />
        <p className="text-sm text-muted-foreground tabular-nums">
          Step {draft.step + 1} of {total}
        </p>
        <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          {title}
        </h2>
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (isReview) void send();
          else next();
        }}
        className="flex flex-col gap-8"
      >
        {/* Honeypot: hidden from people and assistive tech; bots tend to fill it. */}
        <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
          <label htmlFor="website">Website</label>
          <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>

        {isReview ? (
          <div className="flex flex-col gap-6">
            {form.steps.map((s, i) => (
              <section key={s.id} aria-labelledby={`review-${s.id}`} className="rounded-lg border">
                <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5">
                  <h3 id={`review-${s.id}`} className="font-medium">
                    {s.title}
                  </h3>
                  <Button type="button" variant="ghost" size="sm" onClick={() => goTo(i)} className="h-9">
                    <Pencil aria-hidden="true" />
                    Edit<span className="sr-only"> {s.title}</span>
                  </Button>
                </div>
                <dl className="divide-y">
                  {s.questionIds.map((id) => (
                    <div
                      key={id}
                      className="grid gap-1 px-4 py-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4"
                    >
                      <dt className="text-sm text-muted-foreground">{getQuestion(form, id)?.label}</dt>
                      <dd className="text-sm break-words whitespace-pre-wrap">
                        {displayValue(form, id, draft.answers[id], draft.answers)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            <p className="text-sm leading-relaxed text-muted-foreground">
              Sending this requests the guide by email. We will only contact you in the other ways you ticked,
              and you can download the guide on the next page either way.
            </p>
          </div>
        ) : (
          <FieldGroup className="gap-7">
            {current?.questionIds.map((id) => {
              const q = getQuestion(form, id);
              return q ? (
                <QuestionField
                  key={id}
                  question={q}
                  answers={draft.answers}
                  error={errors[id]}
                  onChange={update}
                  phoneCountries={countries}
                  timeZones={timeZones}
                />
              ) : null;
            })}
          </FieldGroup>
        )}

        {submit.kind === "error" && (
          <Alert variant="destructive" role="alert">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>{submit.title}</AlertTitle>
            <AlertDescription>{submit.message}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col-reverse gap-3 border-t pt-6 sm:flex-row sm:justify-between">
          {draft.step > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => goTo(draft.step - 1)}
              className="h-11 px-4"
            >
              <ArrowLeft aria-hidden="true" />
              Back
            </Button>
          ) : (
            <span />
          )}
          <Button
            type="submit"
            disabled={submit.kind === "submitting"}
            className="h-11 px-4 text-[0.9375rem]"
          >
            {submit.kind === "submitting" && <Loader2 className="animate-spin" aria-hidden="true" />}
            {isReview
              ? submit.kind === "error" && submit.retryable
                ? "Try again"
                : "Send me the guide"
              : "Continue"}
            {!isReview && <ArrowRight aria-hidden="true" />}
          </Button>
        </div>
      </form>
    </div>
  );
}

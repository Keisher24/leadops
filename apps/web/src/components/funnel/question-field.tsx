"use client";

import { isSelect, otherKey, type PhoneCountry, type Question } from "@leadops/domain";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

export type AnswerValue = string | string[] | { country: string; number: string } | undefined;
export type AnswerState = Record<string, AnswerValue>;

interface Props {
  question: Question;
  answers: AnswerState;
  error: string | undefined;
  onChange: (id: string, value: AnswerValue) => void;
  phoneCountries: Array<PhoneCountry & { name: string }>;
  timeZones: Array<{ name: string; zones: Array<{ value: string; label: string }> }>;
}

// Funnel controls are larger than the workspace's (comfortable touch targets on phones).
const control = "h-11 text-base md:text-[0.9375rem]";

const AUTOCOMPLETE: Record<string, string> = {
  full_name: "name",
  company: "organization",
};

export function QuestionField({ question: q, answers, error, onChange, phoneCountries, timeZones }: Props) {
  const id = `q-${q.id}`;
  const helpId = q.help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined;
  const invalid = error ? true : undefined;
  const value = answers[q.id];
  const label = (
    <>
      {q.label}
      {!q.required && q.type !== "consent" && (
        <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
      )}
    </>
  );
  const help = q.help && <FieldDescription id={helpId}>{q.help}</FieldDescription>;
  const errorNode = error && <FieldError id={errorId}>{error}</FieldError>;

  const otherId = `${id}-other-text`;
  const otherField = isSelect(q) && q.allowOther && (
    <Field>
      <FieldLabel htmlFor={otherId}>Tell us briefly</FieldLabel>
      <Input
        id={otherId}
        maxLength={200}
        value={typeof answers[otherKey(q.id)] === "string" ? (answers[otherKey(q.id)] as string) : ""}
        onChange={(e) => onChange(otherKey(q.id), e.target.value)}
        className={control}
      />
    </Field>
  );

  switch (q.type) {
    case "text":
    case "email":
      return (
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Input
            id={id}
            name={q.id}
            type={q.type === "email" ? "email" : "text"}
            inputMode={q.type === "email" ? "email" : undefined}
            autoComplete={q.type === "email" ? "email" : (AUTOCOMPLETE[q.id] ?? "off")}
            maxLength={q.type === "text" ? q.maxLength : 254}
            required={q.required}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            value={typeof value === "string" ? value : ""}
            onChange={(e) => onChange(q.id, e.target.value)}
            className={control}
          />
          {help}
          {errorNode}
        </Field>
      );

    case "long_text": {
      const text = typeof value === "string" ? value : "";
      return (
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Textarea
            id={id}
            name={q.id}
            rows={4}
            maxLength={q.maxLength}
            aria-invalid={invalid}
            aria-describedby={[describedBy, `${id}-count`].filter(Boolean).join(" ")}
            value={text}
            onChange={(e) => onChange(q.id, e.target.value)}
            className="min-h-28 text-base md:text-[0.9375rem]"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              {help}
              {errorNode}
            </div>
            <span id={`${id}-count`} className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {text.length}/{q.maxLength}
            </span>
          </div>
        </Field>
      );
    }

    case "phone": {
      const phone =
        value && typeof value === "object" && !Array.isArray(value) ? value : { country: "US", number: "" };
      return (
        <FieldSet data-invalid={invalid} className="gap-2">
          <FieldLegend variant="label">{label}</FieldLegend>
          <div className="flex gap-2">
            <NativeSelect
              aria-label="Country calling code"
              value={phone.country}
              onChange={(e) => onChange(q.id, { ...phone, country: e.target.value })}
              className="w-28 shrink-0 [&_select]:h-11 [&_select]:text-base md:[&_select]:text-[0.9375rem]"
            >
              {phoneCountries.map((c) => (
                <NativeSelectOption key={c.code} value={c.code} title={c.name}>
                  {c.code} +{c.callingCode}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Input
              id={id}
              name={q.id}
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              aria-label="Phone number"
              aria-invalid={invalid}
              aria-describedby={describedBy}
              maxLength={32}
              value={phone.number}
              onChange={(e) => onChange(q.id, { ...phone, number: e.target.value })}
              className={control}
            />
          </div>
          {help}
          {errorNode}
        </FieldSet>
      );
    }

    case "timezone":
      return (
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <NativeSelect
            id={id}
            name={q.id}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            value={typeof value === "string" ? value : ""}
            onChange={(e) => onChange(q.id, e.target.value)}
            className="w-full [&_select]:h-11 [&_select]:text-base md:[&_select]:text-[0.9375rem]"
          >
            <NativeSelectOption value="">Choose your time zone</NativeSelectOption>
            {timeZones.map((group) => (
              <NativeSelectOptGroup key={group.name} label={group.name}>
                {group.zones.map((z) => (
                  <NativeSelectOption key={z.value} value={z.value}>
                    {z.label}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            ))}
          </NativeSelect>
          {help}
          {errorNode}
        </Field>
      );

    case "single_select": {
      const selected = typeof value === "string" ? value : "";
      return (
        <FieldSet data-invalid={invalid} className="gap-3">
          <FieldLegend variant="label">{label}</FieldLegend>
          {help}
          <RadioGroup
            name={q.id}
            value={selected}
            onValueChange={(v) => onChange(q.id, String(v))}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            className="grid gap-2 sm:grid-cols-2"
          >
            {q.options.map((o) => {
              const optionId = `${id}-${o.value}`;
              return (
                <FieldLabel key={o.value} htmlFor={optionId}>
                  <Field orientation="horizontal" className="min-h-11 items-center">
                    <RadioGroupItem
                      value={o.value}
                      id={optionId}
                      aria-invalid={invalid}
                      className="border-muted-foreground"
                    />
                    <FieldContent>
                      <FieldTitle className="font-normal">{o.label}</FieldTitle>
                    </FieldContent>
                  </Field>
                </FieldLabel>
              );
            })}
          </RadioGroup>
          {selected === "other" && otherField}
          {errorNode}
        </FieldSet>
      );
    }

    case "multi_select":
    case "consent": {
      const chosen = Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [];
      const choices =
        q.type === "consent"
          ? q.purposes.map((p) => ({ value: p.purpose as string, label: p.label }))
          : q.options;
      return (
        <FieldSet data-invalid={invalid} aria-describedby={describedBy} className="gap-3">
          <FieldLegend variant="label">{label}</FieldLegend>
          {help}
          <div className={q.type === "consent" ? "flex flex-col gap-2" : "grid gap-2 sm:grid-cols-2"}>
            {choices.map((p) => {
              const optionId = `${id}-${p.value}`;
              return (
                <FieldLabel key={p.value} htmlFor={optionId}>
                  <Field orientation="horizontal" className="min-h-11 items-center">
                    <Checkbox
                      className="border-muted-foreground"
                      id={optionId}
                      name={q.id}
                      aria-invalid={invalid}
                      value={p.value}
                      checked={chosen.includes(p.value)}
                      onCheckedChange={(checked) =>
                        onChange(
                          q.id,
                          checked ? [...new Set([...chosen, p.value])] : chosen.filter((c) => c !== p.value),
                        )
                      }
                    />
                    <FieldContent>
                      <FieldTitle className="font-normal leading-snug">{p.label}</FieldTitle>
                    </FieldContent>
                  </Field>
                </FieldLabel>
              );
            })}
          </div>
          {chosen.includes("other") && otherField}
          {errorNode}
        </FieldSet>
      );
    }
  }
}

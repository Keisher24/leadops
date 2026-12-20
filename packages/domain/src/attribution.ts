import { z } from "zod";

/**
 * Campaign attribution captured on the landing page. Only UTM parameters, the landing
 * path and capture time are kept; click identifiers are not stored (no consent flow
 * for them yet). Values are length-limited and stripped of control characters.
 */

export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

// biome-ignore lint/suspicious/noControlCharactersInRegex: intentionally matching control characters
const clean = (v: string) => v.replace(/[\u0000-\u001F\u007F]/g, "").trim();
const utmValue = z.string().max(200).transform(clean);

export const touchSchema = z
  .object({
    utm_source: utmValue.optional(),
    utm_medium: utmValue.optional(),
    utm_campaign: utmValue.optional(),
    utm_content: utmValue.optional(),
    utm_term: utmValue.optional(),
    landing_path: z
      .string()
      .max(300)
      .regex(/^\/[^\s]*$/, "relative path"),
    captured_at: z.iso.datetime(),
  })
  .strict();

export type Touch = z.infer<typeof touchSchema>;

export const attributionSchema = z
  .object({ firstTouch: touchSchema.nullable(), lastTouch: touchSchema.nullable() })
  .strict();

export type Attribution = z.infer<typeof attributionSchema>;
export const EMPTY_ATTRIBUTION: Attribution = { firstTouch: null, lastTouch: null };

/** Builds a touch from a landing-page URL. */
export function touchFromUrl(url: URL, now: Date): Touch {
  const touch: Touch = { landing_path: url.pathname.slice(0, 300), captured_at: now.toISOString() };
  for (const key of UTM_KEYS) {
    const value = url.searchParams.get(key);
    if (value) touch[key] = clean(value).slice(0, 200);
  }
  return touch;
}

export const hasUtm = (touch: Touch | null) => !!touch && UTM_KEYS.some((k) => touch[k]);

/**
 * First touch is kept from the first visit; last touch is replaced only by a visit that
 * carries campaign parameters (plain navigation does not overwrite attribution).
 */
export function mergeTouch(current: Attribution, touch: Touch): Attribution {
  return {
    firstTouch: current.firstTouch ?? touch,
    lastTouch: hasUtm(touch) || !current.lastTouch ? touch : current.lastTouch,
  };
}

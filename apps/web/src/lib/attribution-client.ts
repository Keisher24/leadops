import {
  type Attribution,
  attributionSchema,
  EMPTY_ATTRIBUTION,
  mergeTouch,
  touchFromUrl,
} from "@leadops/domain";

/**
 * Browser-side first/last-touch capture. Stores UTM parameters and the landing path
 * only (no personal data, no third-party identifiers) in localStorage per campaign.
 */
const storageKey = (slug: string) => `leadops:attribution:${slug}`;

export function readAttribution(slug: string): Attribution {
  try {
    const raw = window.localStorage.getItem(storageKey(slug));
    if (!raw) return EMPTY_ATTRIBUTION;
    const parsed = attributionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : EMPTY_ATTRIBUTION;
  } catch {
    return EMPTY_ATTRIBUTION;
  }
}

export function captureAttribution(slug: string, href = window.location.href): Attribution {
  const next = mergeTouch(readAttribution(slug), touchFromUrl(new URL(href), new Date()));
  try {
    window.localStorage.setItem(storageKey(slug), JSON.stringify(next));
  } catch {
    // Storage can be unavailable (private mode, quota): attribution is best effort.
  }
  return next;
}

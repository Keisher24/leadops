/**
 * Server-side catalogue of downloadable lead magnets. Deliveries reference an id from
 * here, never a client-supplied URL or path. The file lives outside the public web
 * root and is only served for a valid, unexpired receipt token.
 */
export interface LeadMagnet {
  id: string;
  title: string;
  /** File name under apps/web/assets/guides/. */
  fileName: string;
  /** Download name offered to the browser. */
  downloadName: string;
  /** Demo content is labelled as such wherever it is shown. */
  demo: boolean;
}

export const LEAD_MAGNETS = {
  "agency-growth-guide": {
    id: "agency-growth-guide",
    title: "Right fit, right time, right person (demo guide)",
    fileName: "right-fit-right-time-right-person-demo.pdf",
    downloadName: "Right-fit-right-time-right-person-demo.pdf",
    demo: true,
  },
} as const satisfies Record<string, LeadMagnet>;

export type LeadMagnetId = keyof typeof LEAD_MAGNETS;

/**
 * Campaigns do not yet carry their own artifact setting (campaign settings ship with the
 * owner settings milestone), so every campaign offers the default guide.
 */
export const DEFAULT_LEAD_MAGNET_ID: LeadMagnetId = "agency-growth-guide";

export function getLeadMagnet(id: string): LeadMagnet | undefined {
  return Object.hasOwn(LEAD_MAGNETS, id) ? LEAD_MAGNETS[id as LeadMagnetId] : undefined;
}

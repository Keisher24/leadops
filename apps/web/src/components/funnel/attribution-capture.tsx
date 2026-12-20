"use client";

import { useEffect } from "react";
import { captureAttribution } from "@/lib/attribution-client";

/** Records first/last touch for this campaign on page load. Renders nothing. */
export function AttributionCapture({ slug }: { slug: string }) {
  useEffect(() => {
    captureAttribution(slug);
  }, [slug]);
  return null;
}

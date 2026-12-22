"use client";

import { useEffect } from "react";
import { captureAttribution } from "@/lib/attribution-client";

/** Records first/last touch and an anonymous visit count on page load. Renders nothing. */
export function AttributionCapture({ slug }: { slug: string }) {
  useEffect(() => {
    captureAttribution(slug);
    // One anonymous count per browser session. No identifier leaves the page.
    const key = `leadops:visited:${slug}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    fetch(`/api/v1/funnels/${slug}/visits`, { method: "POST", keepalive: true }).catch(() => {});
  }, [slug]);
  return null;
}

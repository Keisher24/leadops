import { cn } from "@/lib/utils";

/** Original LeadOps wordmark: a stepped funnel glyph plus the product name. */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5 text-primary">
        <rect x="2" y="3" width="16" height="3" rx="1" fill="currentColor" />
        <rect x="5" y="8.5" width="10" height="3" rx="1" fill="currentColor" opacity="0.75" />
        <rect x="8" y="14" width="4" height="3" rx="1" fill="currentColor" opacity="0.5" />
      </svg>
      LeadOps
    </span>
  );
}

import { cn } from "@/lib/utils";

/**
 * Horizontally scrollable container for wide tables on narrow screens. It is focusable
 * so keyboard users can scroll it (WCAG 2.1.1, axe "scrollable-region-focusable").
 */
export function ScrollRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be keyboard-focusable
      tabIndex={0}
      className={cn(
        "relative overflow-x-auto rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      {children}
    </section>
  );
}

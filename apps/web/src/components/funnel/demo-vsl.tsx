import { Captions, Film } from "lucide-react";

/**
 * Video slot for the sales video. No authorized video has been supplied yet, so this is
 * an explicitly labelled poster with no fake play control; the full script is published
 * as a transcript on the page. Swap in a captioned <video> when the asset arrives.
 */
export function DemoVsl({ transcriptId }: { transcriptId: string }) {
  return (
    <figure className="flex flex-col gap-2">
      <div className="relative isolate flex min-h-64 flex-col justify-between gap-6 overflow-hidden rounded-lg bg-foreground p-5 text-background sm:aspect-video sm:min-h-0 sm:p-6">
        {/* Quiet engineered backdrop: hairline grid, no gradients or glow. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 opacity-[0.07] [background-image:linear-gradient(to_right,currentColor_1px,transparent_1px),linear-gradient(to_bottom,currentColor_1px,transparent_1px)] [background-size:32px_32px]"
        />
        <div className="flex items-center gap-2 text-xs font-medium tracking-wide uppercase opacity-80">
          <Film className="size-4" aria-hidden="true" />
          Video slot · demo
        </div>
        <div className="flex max-w-md flex-col gap-2">
          <p className="text-lg font-semibold tracking-tight text-balance sm:text-2xl">
            The 4-minute walkthrough of this guide goes here.
          </p>
          <p className="text-sm text-pretty opacity-75">
            No video has been supplied for this demo campaign, so nothing plays. The complete script is
            available as a transcript below.
          </p>
        </div>
        <a
          href={`#${transcriptId}`}
          className="inline-flex h-10 w-fit items-center gap-2 rounded-lg border border-background/25 px-3 text-sm font-medium outline-none hover:bg-background/10 focus-visible:ring-3 focus-visible:ring-background/50"
        >
          <Captions className="size-4" aria-hidden="true" />
          Read the transcript
        </a>
      </div>
      <figcaption className="text-xs text-muted-foreground">
        Demo asset: placeholder poster for a business-supplied, captioned video.
      </figcaption>
    </figure>
  );
}

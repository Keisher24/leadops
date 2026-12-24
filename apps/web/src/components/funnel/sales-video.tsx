"use client";

import { ArrowRight, Play, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";

const FILE = "/vsl/qualified-lead-playbook";

/**
 * The sales video, served from this site so no third party sees the visitor. Nothing but the
 * poster loads until someone presses play.
 */
export function SalesVideo({ slug, transcriptId }: { slug: string; transcriptId: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"idle" | "playing" | "ended" | "failed">("idle");
  const play = () => {
    setState("playing");
    video.current?.focus();
    // A failed load is reported by onError. A blocked play leaves the normal controls.
    video.current?.play().catch(() => {});
  };
  return (
    <figure className="flex flex-col gap-2">
      <div className="relative aspect-video overflow-hidden rounded-lg border bg-muted">
        <video
          ref={video}
          className="size-full"
          poster={`${FILE}.jpg`}
          preload="none"
          playsInline
          controls={state === "playing"}
          aria-label="Video: what the free guide covers"
          onPlay={() => setState("playing")}
          onEnded={() => setState("ended")}
          onError={() => setState("failed")}
          src={`${FILE}.mp4`}
        >
          <track kind="captions" src={`${FILE}.vtt`} srcLang="en" label="English" />
        </video>
        {state === "idle" && (
          <button
            type="button"
            onClick={play}
            className="group absolute inset-0 grid cursor-pointer place-items-end p-3 outline-none sm:p-6 focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="grid size-12 place-items-center rounded-full sm:size-16 bg-primary text-primary-foreground shadow-sm ring-4 ring-background transition-transform group-hover:scale-105 motion-reduce:transition-none">
              <Play className="ml-0.5 size-5 fill-current sm:size-7" aria-hidden="true" />
            </span>
            <span className="sr-only">Play video, 1 minute</span>
          </button>
        )}
        {state === "ended" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background p-4">
            <Link
              href={`/f/${slug}/apply`}
              className={buttonVariants({ size: "lg", className: "h-11 px-4" })}
            >
              Claim your free PDF
              <ArrowRight aria-hidden="true" />
            </Link>
            <Button variant="ghost" onClick={play} className="h-11">
              <RotateCcw aria-hidden="true" />
              Watch again
            </Button>
          </div>
        )}
        {state === "failed" && (
          <p
            role="alert"
            className="absolute inset-0 grid place-items-center bg-background p-6 text-center text-sm"
          >
            The video could not play. The full transcript is below.
          </p>
        )}
      </div>
      <figcaption className="text-sm text-muted-foreground">
        1 minute, with sound and captions.{" "}
        <a href={`#${transcriptId}`} className="underline underline-offset-4">
          Read the transcript
        </a>
      </figcaption>
    </figure>
  );
}

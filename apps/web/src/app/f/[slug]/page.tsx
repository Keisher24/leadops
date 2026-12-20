import { getLeadMagnet } from "@leadops/domain";
import { ArrowRight, Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AttributionCapture } from "@/components/funnel/attribution-capture";
import { DemoVsl } from "@/components/funnel/demo-vsl";
import { buttonVariants } from "@/components/ui/button";
import { loadFunnel } from "@/lib/server/funnel";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/f/[slug]">): Promise<Metadata> {
  const funnel = await loadFunnel((await params).slug);
  return { title: funnel ? `Free guide · ${funnel.workspaceName}` : "Not found" };
}

const chapters = [
  {
    title: "Separate fit from readiness",
    body: "Two different questions: can you help this business at all, and is now the time? Keeping them apart stops good-fit leads from being pushed too early.",
  },
  {
    title: "Ask questions that produce evidence",
    body: "Ranges instead of open numbers, a real 'not sure' option, and only the fields you will actually use.",
  },
  {
    title: "Respond fast, say what happens next",
    body: "Deliver what was promised first, then follow up only in the ways the person agreed to.",
  },
  {
    title: "Measure with denominators",
    body: "Report 12 of 40, not '30%'. Show N/A for an empty denominator instead of a misleading zero.",
  },
];

const steps = [
  { title: "Answer a few questions", body: "About two minutes. Phone number is optional." },
  { title: "Get the guide right away", body: "We email it, and the next page has a direct download too." },
  { title: "Follow-up only if you ask", body: "You choose whether, and how, anyone contacts you." },
];

const faqs = [
  {
    q: "Is the guide really free?",
    a: "Yes. There is no payment step, and you can download it from the confirmation page whether or not you want to talk to anyone.",
  },
  {
    q: "Do I have to take a call?",
    a: "No. Follow-up permissions are separate, unticked choices at the end of the form. If you leave them unticked, nobody will call you.",
  },
  {
    q: "Why do you ask about budget and timing?",
    a: "So that if you do ask for follow-up, the conversation is about your situation rather than a generic pitch. 'Not sure yet' is always a valid answer.",
  },
  {
    q: "What happens to my answers?",
    a: "They are stored by the business running this page to send your guide and, if you allow it, to prepare a follow-up. They are not sold or shared with advertisers.",
  },
];

export default async function FunnelLandingPage({ params }: PageProps<"/f/[slug]">) {
  const { slug } = await params;
  const funnel = await loadFunnel(slug);
  if (!funnel) notFound();
  const guide = getLeadMagnet(funnel.artifact);
  const applyHref = `/f/${funnel.slug}/apply` as const;
  const cta = cn(buttonVariants({ size: "lg" }), "h-11 px-4 text-[0.9375rem]");

  return (
    <>
      <AttributionCapture slug={funnel.slug} />

      <section className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-10 md:px-6 md:py-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center lg:gap-14">
        <div className="flex flex-col gap-6">
          <p className="text-sm font-medium text-primary">Free PDF guide{guide?.demo && " · demo content"}</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-5xl">
            Know which leads are worth a call before you pick up the phone.
          </h1>
          <p className="max-w-[60ch] text-lg leading-relaxed text-pretty text-muted-foreground">
            A short, practical guide for small service teams: how to qualify inbound interest, ask questions
            that produce real answers, and follow up without pressure.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href={applyHref} className={cta}>
              Claim your free PDF
              <ArrowRight aria-hidden="true" />
            </Link>
            <p className="text-sm text-muted-foreground">About 2 minutes · no payment · no call required</p>
          </div>
        </div>
        <DemoVsl transcriptId="transcript" />
      </section>

      <section aria-labelledby="inside" className="border-t">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-12 md:px-6 md:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-2">
            <h2 id="inside" className="text-2xl font-semibold tracking-tight">
              What's inside
            </h2>
            <p className="text-muted-foreground">
              {guide?.title ?? "The guide"}: five pages, four ideas and a one-page checklist.
            </p>
          </div>
          <ol className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2">
            {chapters.map((c, i) => (
              <li key={c.title} className="flex flex-col gap-2 bg-background p-5">
                <span className="font-mono text-xs text-muted-foreground tabular-nums">0{i + 1}</span>
                <h3 className="font-medium">{c.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{c.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="how" className="border-t bg-muted/40">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-12 md:px-6 md:py-16 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <h2 id="how" className="text-2xl font-semibold tracking-tight">
              Who it's for
            </h2>
            <ul className="flex flex-col gap-3">
              {[
                "Owners and small teams who get inbound enquiries and want to spend time on the right ones.",
                "Agencies and consultants selling services in the low thousands per month.",
                "Anyone setting up a follow-up process for the first time.",
              ].map((item) => (
                <li key={item} className="flex gap-3 text-pretty">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-4">
            <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
            <ol className="flex flex-col gap-4">
              {steps.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span
                    aria-hidden="true"
                    className="grid size-7 shrink-0 place-items-center rounded-full border bg-background text-sm font-medium tabular-nums"
                  >
                    {i + 1}
                  </span>
                  <div className="flex flex-col gap-0.5">
                    <h3 className="font-medium">{s.title}</h3>
                    <p className="text-sm text-muted-foreground">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section aria-labelledby="transcript" className="border-t">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-12 md:px-6 md:py-16">
          <h2 id="transcript" className="scroll-mt-6 text-2xl font-semibold tracking-tight">
            Video transcript
          </h2>
          <p className="text-sm text-muted-foreground">Demo script for the video slot above.</p>
          <div className="flex flex-col gap-4 leading-relaxed text-pretty">
            <p>
              If you run a small service business, you probably know the feeling: an enquiry comes in, you
              jump on a call, and fifteen minutes later it's clear it was never going to work. Wrong budget,
              wrong timing, or the person you're speaking to can't make the decision.
            </p>
            <p>
              This guide is about avoiding that, without becoming cold or pushy. The first idea is to separate
              two questions that usually get blended together. Fit: can we actually help this business? And
              readiness: is now the right time, and is this the right person?
            </p>
            <p>
              The second idea is to ask questions that produce evidence. Budget ranges instead of an open
              number. A clear "not sure yet" option. And only the questions you'll genuinely use.
            </p>
            <p>
              Third: deliver what you promised, quickly, and follow up only in the ways people agreed to. And
              fourth: measure honestly, with the denominator next to every rate.
            </p>
            <p>
              The guide is free and takes about ten minutes to read. If you'd like a copy, answer a few short
              questions and it's yours, with no call required.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="faq" className="border-t">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-12 md:px-6 md:py-16">
          <h2 id="faq" className="text-2xl font-semibold tracking-tight">
            Questions
          </h2>
          <div className="divide-y rounded-lg border">
            {faqs.map((f) => (
              <details key={f.q} className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span
                    aria-hidden="true"
                    className="text-muted-foreground transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="px-4 pb-4 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t bg-muted/40">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-4 px-4 py-12 md:flex-row md:items-center md:justify-between md:px-6">
          <div className="flex flex-col gap-1">
            <h2 className="text-xl font-semibold tracking-tight">Get the Qualified Lead Playbook</h2>
            <p className="text-sm text-muted-foreground">Free, five pages, delivered instantly.</p>
          </div>
          <Link href={applyHref} className={cta}>
            Claim your free PDF
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </section>
    </>
  );
}

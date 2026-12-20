import { CircleCheck, Download, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReceiptStatus } from "@/components/funnel/receipt-status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { env } from "@/lib/server/env";
import { loadFunnel } from "@/lib/server/funnel";
import { loadReceiptView } from "@/lib/server/receipt-view";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

// The URL carries a receipt token: never leak it to other sites via Referer.
export const metadata: Metadata = { title: "Request received", referrer: "no-referrer" };

export default async function ThanksPage({ params, searchParams }: PageProps<"/f/[slug]/thanks">) {
  const { slug } = await params;
  const { r } = await searchParams;
  const funnel = await loadFunnel(slug);
  if (!funnel) notFound();
  const token = typeof r === "string" ? r : "";
  const view = token ? await loadReceiptView(token) : ({ ok: false, reason: "invalid" } as const);
  const back = `/f/${funnel.slug}` as const;

  if (!view.ok || (view.campaignSlug && view.campaignSlug !== funnel.slug)) {
    const expired = !view.ok && view.reason === "expired";
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-16 md:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          {expired ? "This link has expired" : "We couldn't find that request"}
        </h1>
        <p className="text-muted-foreground">
          {expired
            ? "Confirmation links stay valid for 30 days. You can request the guide again in about two minutes."
            : "The confirmation link looks incomplete. If you just submitted the form, check your inbox for the guide, or request it again."}
        </p>
        <Link href={back} className={cn(buttonVariants({ variant: "outline" }), "h-11 w-fit px-4")}>
          Back to the guide page
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8 px-4 py-12 md:px-6 md:py-16">
      <div className="flex flex-col gap-4">
        <CircleCheck className="size-8 text-primary" aria-hidden="true" />
        <h1 className="text-3xl font-semibold tracking-tight text-balance">Your request is received</h1>
        <p className="text-lg text-muted-foreground">Check your inbox for your guide.</p>
        <ReceiptStatus token={view.token} initial={view.deliveryStatus} initialSimulated={view.simulated} />
      </div>

      {view.simulated || env().MAIL_PROVIDER === "mock" ? (
        <Alert>
          <Info aria-hidden="true" />
          <AlertTitle>Demo mode: email is simulated</AlertTitle>
          <AlertDescription>
            This demo uses a mock mail provider, so no real email leaves the system. Download the guide below
            instead.
          </AlertDescription>
        </Alert>
      ) : null}

      {view.guide && (
        <section aria-labelledby="download" className="flex flex-col gap-3 rounded-lg border p-5">
          <h2 id="download" className="font-medium">
            Prefer not to wait?
          </h2>
          <p className="text-sm text-muted-foreground">
            {view.guide.title} · PDF. This link is private to your request and works for 30 days.
          </p>
          <a
            href={view.guide.downloadPath}
            className={cn(buttonVariants(), "h-11 w-fit px-4 text-[0.9375rem]")}
            download
          >
            <Download aria-hidden="true" />
            Download the guide
          </a>
        </section>
      )}

      <section aria-labelledby="next" className="flex flex-col gap-2">
        <h2 id="next" className="font-medium">
          What happens next
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          If you allowed a follow-up, someone from {funnel.workspaceName} may contact you during reasonable
          hours in the time zone you gave. If you didn't, nobody will contact you beyond sending this guide.
        </p>
      </section>
    </div>
  );
}

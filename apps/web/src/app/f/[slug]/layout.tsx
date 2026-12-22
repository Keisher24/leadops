import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { loadFunnel } from "@/lib/server/funnel";

export default async function FunnelLayout({ children, params }: LayoutProps<"/f/[slug]">) {
  const { slug } = await params;
  const funnel = await loadFunnel(slug);
  if (!funnel) notFound();

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
          <Link
            href={`/f/${funnel.slug}`}
            className="flex min-w-0 items-center gap-2 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span
              aria-hidden="true"
              className="grid size-6 shrink-0 place-items-center rounded-md bg-primary text-xs text-primary-foreground"
            >
              {funnel.workspaceName.slice(0, 1)}
            </span>
            <span className="truncate">{funnel.workspaceName}</span>
          </Link>
          <Badge variant="outline" className="shrink-0">
            Demo campaign
          </Badge>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t bg-muted/40">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-muted-foreground md:flex-row md:justify-between md:px-6">
          <div className="flex max-w-prose flex-col gap-1">
            <p className="font-medium text-foreground">{funnel.workspaceName}</p>
            <p>
              Privacy: your answers are used to send the guide you request and, only if you choose, to follow
              up. We never sell your information. This is a portfolio demo with a fictional business;
              questions go to{" "}
              <span className="font-mono text-xs">privacy@demo-growth-agency.example.test</span>.
            </p>
          </div>
          <p className="md:text-right">
            Built with LeadOps
            <span className="block text-xs">
              No tracking pixels or third-party analytics. We only count total visits.
            </span>
          </p>
        </div>
      </footer>
    </div>
  );
}

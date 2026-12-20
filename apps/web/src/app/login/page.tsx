import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { safeNextPath } from "@/lib/authz";
import { resolveActor } from "@/lib/server/actor";
import { env } from "@/lib/server/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const DEMO_ACCOUNTS = [
  { email: "owner@demo.leadops.test", role: "Owner", detail: "Full workspace control" },
  { email: "setter@demo.leadops.test", role: "Setter", detail: "Works leads, no settings" },
  { email: "reviewer@demo.leadops.test", role: "Reviewer", detail: "Read-only" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const nextPath = safeNextPath(next);
  const { userId } = await resolveActor();
  if (userId) redirect(nextPath as "/app");
  const demoMode = env().DEMO_MODE;

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,32rem)]">
      <section className="hidden flex-col justify-between border-r bg-muted/40 p-10 lg:flex">
        <Brand />
        <div className="flex max-w-md flex-col gap-4">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">
            Every inbound lead, ranked with the evidence behind it.
          </h1>
          <p className="text-pretty leading-relaxed text-muted-foreground">
            LeadOps turns funnel submissions into a prioritized setter queue. Qualification rules are explicit
            and versioned; every score shows the answers that produced it.
          </p>
        </div>
        <p className="text-xs text-muted-foreground">Portfolio project. All data shown is synthetic.</p>
      </section>

      <section className="flex flex-col justify-center gap-8 px-4 py-10 sm:px-10">
        <div className="flex flex-col gap-2">
          <Brand className="lg:hidden" />
          <h2 className="text-xl font-semibold tracking-tight">Sign in to your workspace</h2>
          <p className="text-sm text-muted-foreground">Staff accounts are created by a workspace owner.</p>
        </div>
        <LoginForm nextPath={nextPath} demoAccounts={demoMode ? DEMO_ACCOUNTS : []} />
      </section>
    </main>
  );
}

import { ROLE_LABELS } from "@leadops/domain";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/app/app-header";
import { NoWorkspace } from "@/components/app/no-workspace";
import { resolveActor } from "@/lib/server/actor";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { userId, actor } = await resolveActor();
  if (!userId) redirect("/login");
  if (!actor) return <NoWorkspace />;

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:ring-3 focus:ring-ring/50"
      >
        Skip to content
      </a>
      <AppHeader
        workspaceName={actor.workspaceName}
        isDemo={actor.isDemoWorkspace}
        user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABELS[actor.role] }}
      />
      <main id="main" className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 md:px-6">
        {children}
      </main>
    </div>
  );
}

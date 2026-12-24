import Link from "next/link";
import { Brand } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { UserMenu } from "./user-menu";

export function AppHeader({
  workspaceName,
  isDemo,
  user,
}: {
  workspaceName: string;
  isDemo: boolean;
  user: { name: string; email: string; roleLabel: string };
}) {
  return (
    <header className="sticky top-0 z-10 h-14 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-full max-w-7xl items-center gap-3 px-4 md:px-6">
        <Link
          href="/app"
          className="flex rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Brand />
        </Link>
        <Separator orientation="vertical" className="hidden h-5 data-vertical:self-center md:block" />
        <div className="hidden min-w-0 items-center gap-2 md:flex">
          <span className="truncate text-sm font-medium">{workspaceName}</span>
          {isDemo && (
            <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
              Demo data
            </Badge>
          )}
        </div>
        <nav
          aria-label="Workspace"
          className="flex items-center gap-3 text-sm font-medium [&_a:hover]:underline"
        >
          <Link href="/app" className="hidden sm:block">
            Overview
          </Link>
          <Link href="/app/leads">Leads</Link>
          <Link href="/app/pipeline">Pipeline</Link>
          <Link href="/app/voice">Voice</Link>
          <Link href="/app/dashboard" className="hidden sm:block">
            Dashboard
          </Link>
        </nav>
        <div className="ml-auto">
          <UserMenu {...user} />
        </div>
      </div>
    </header>
  );
}

import { Brand } from "@/components/brand";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

export function NoWorkspace() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6">
      <Brand />
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No workspace access</EmptyTitle>
          <EmptyDescription>
            You are signed in, but your account is not a member of any workspace. Ask a workspace owner to
            invite you.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </main>
  );
}

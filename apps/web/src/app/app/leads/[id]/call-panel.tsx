import { type detail, leadCalls, type Staff } from "@leadops/db";
import { callBlockLabel, can } from "@leadops/domain";
import { VOICE_SCENARIOS } from "@leadops/integrations";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { moment } from "@/lib/format";
import { getDb } from "@/lib/server/db";
import { askForCall, update } from "../../actions";
import { callResult } from "../../voice/result";
import { PermissionFields } from "./work-panel";

export async function CallPanel({
  actor,
  row,
}: {
  actor: Staff;
  row: NonNullable<Awaited<ReturnType<typeof detail>>>;
}) {
  const { l, c } = row;
  const { blocks, calls } = await leadCalls(getDb(), actor, l.id);
  const write = can(actor.role, "leads.write");
  // Only the AI permission can be fixed here; team permission and time zone have their own forms.
  const askAi = write && row.permission && blocks.length === 1 && blocks[0] === "no_ai_permission";
  if (!calls.length && (blocks.includes("stage") || !write)) return null;
  return (
    <section>
      <h2>AI call</h2>
      {calls.length > 0 && (
        <ul className="mb-3 divide-y">
          {calls.map((call) => (
            <li key={call.id} className="flex flex-wrap justify-between gap-x-3 py-2">
              <Link href={`/app/voice/${call.id}`} className="font-medium underline underline-offset-4">
                {callResult(call)}
              </Link>
              <span className="text-muted-foreground">{moment(call.createdAt, c.timeZone ?? row.zone)}</span>
            </li>
          ))}
        </ul>
      )}
      {!write ? null : askAi ? (
        <>
          <p className="mb-3 text-muted-foreground">
            They have not agreed to AI calls. This is separate from contact by your team. Record it only if
            they said yes to an AI calling them.
          </p>
          <form action={update.bind(null, l.id, l.version)} className="grid min-w-0 gap-3">
            <PermissionFields kind="permit_ai" />
            <Button type="submit" variant="outline">
              Save AI call permission
            </Button>
          </form>
        </>
      ) : blocks.length ? (
        <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
          {blocks.map((b) => (
            <li key={b}>{callBlockLabel(b)}</li>
          ))}
        </ul>
      ) : (
        <form action={askForCall.bind(null, l.id)} className="grid min-w-0 gap-3">
          <p className="text-muted-foreground">
            An owner approves each call first. Simulated: no phone rings, and a practice lead answers.
          </p>
          <label>
            Practice lead
            <select
              name="scenario"
              className="mt-1 w-full rounded-lg border border-muted-foreground bg-background p-2"
            >
              {VOICE_SCENARIOS.flatMap((s) =>
                s.label ? (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ) : (
                  []
                ),
              )}
            </select>
          </label>
          <Button type="submit" variant="outline">
            Request AI call
          </Button>
        </form>
      )}
    </section>
  );
}

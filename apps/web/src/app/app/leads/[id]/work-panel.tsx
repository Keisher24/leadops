import { allowsTask, available, type detail, outcomes, type Staff } from "@leadops/db";
import { can, canBook, eventLabel } from "@leadops/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { moment } from "@/lib/format";
import { getDb } from "@/lib/server/db";
import { work } from "../../actions";

export async function WorkPanel({
  actor,
  row,
}: {
  actor: Staff;
  row: NonNullable<Awaited<ReturnType<typeof detail>>>;
}) {
  const { l, c, appointment: b } = row;
  const zone = c.timeZone;
  const write = can(actor.role, "leads.write");
  const select = "mt-1 w-full rounded-lg border border-muted-foreground bg-background p-2";
  const finishedMeeting = l.stage === "booked" && b && +b.startsAt <= Date.now();
  const upcoming = b && +b.startsAt > Date.now();
  if ((l.stage === "booked" && !finishedMeeting) || (l.stage === "won" && upcoming)) {
    return (
      <section>
        <h2>Discovery meeting</h2>
        {b ? (
          <>
            <p className="font-medium text-primary">Confirmed · simulated</p>
            <p className="mt-2">{moment(b.startsAt, b.timeZone)} · 30 min</p>
            <p>{b.timeZone.replaceAll("_", " ")}</p>
            {upcoming && l.stage === "booked" && (
              <p className="mt-2 text-xs text-muted-foreground">
                Decided early? Under Update lead, move them to Won or Lost. Lost frees this time. Record a
                no-show after the meeting starts.
              </p>
            )}
            <p className="mt-3 border-t pt-3">Confirmation {b.confirmation}</p>
            <p className="text-xs text-muted-foreground">
              No real email or calendar invite.
              {b.confirmation === "queued" ? " Refresh for worker status." : ""}
            </p>
          </>
        ) : (
          <p>Demo stage only. No reservation recorded.</p>
        )}
      </section>
    );
  }
  if (!allowsTask(l.stage) && !finishedMeeting) return null;
  if (!row.permission || !zone)
    return (
      <section>
        <h2>Follow-up</h2>
        <p>
          {c.suppressed
            ? "Do not contact."
            : c.identityConflict
              ? "Resolve the identity conflict before follow-up."
              : !row.permission
                ? "Human follow-up permission is required."
                : "A confirmed time zone is required."}
        </p>
      </section>
    );
  const submit = work.bind(null, l.id, l.version, zone);
  const slots = write && canBook(l.stage) ? await available(getDb(), actor, zone) : [];
  return (
    <>
      {write && canBook(l.stage) && (
        <section>
          <h2>Book discovery meeting</h2>
          <p className="mb-3 text-muted-foreground">
            Simulated calendar · 30 min · {zone.replaceAll("_", " ")}
          </p>
          {slots.length ? (
            <form action={submit} className="grid min-w-0 gap-3">
              <input type="hidden" name="operation" value="reserve" />
              <label className="min-w-0">
                Available times
                <select required name="slot" defaultValue="" className={select}>
                  <option value="" disabled>
                    Choose a time
                  </option>
                  {slots.map((s) => (
                    <option key={s.slotId} value={s.slotId}>
                      {moment(new Date(s.startUtc), zone)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                  name="agreement"
                  value="yes"
                />
                I verified the fit and the prospect agreed to this time and time zone.
              </label>
              <Button type="submit">Book simulated meeting</Button>
            </form>
          ) : (
            <p>No openings in the next seven days. Refresh to check again.</p>
          )}
        </section>
      )}
      <section>
        <h2>Follow-up</h2>
        <p className="mb-3 text-muted-foreground">
          {l.nextActionAt ? `Due ${moment(l.nextActionAt, zone)}` : "No open task"} ·{" "}
          {zone.replaceAll("_", " ")}
        </p>
        {write && (
          <form action={submit} className="grid min-w-0 gap-3">
            <label>
              Task or call outcome
              <select name="operation" className={select}>
                <option value="schedule">{l.nextActionAt ? "Change follow-up date" : "Set follow-up"}</option>
                {l.nextActionAt && <option value="complete">Complete task</option>}
                {outcomes.map((o) => (
                  <option value={o} key={o}>
                    Log · {eventLabel(o)}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="when" className="min-w-0">
              Next follow-up in {zone.replaceAll("_", " ")}
              <Input
                id="when"
                type="datetime-local"
                name="when"
                className="mt-1 min-w-0 w-full border-muted-foreground"
              />
            </label>
            <label htmlFor="reason">
              Outcome or next step
              <Input
                id="reason"
                required
                name="reason"
                className="mt-1 border-muted-foreground"
                maxLength={1000}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Scheduling requires a future time. Log an outcome without a time to close the task. No calls are
              placed.
            </p>
            <Button type="submit" variant="outline">
              Save follow-up
            </Button>
          </form>
        )}
      </section>
    </>
  );
}

import { allowsTask, available, type detail, outcomes, type Staff } from "@leadops/db";
import {
  CONSENT_METHODS,
  can,
  canBook,
  eventLabel,
  TIME_ZONE_COUNTRIES,
  timeZoneGroups,
  timeZoneLabel,
} from "@leadops/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { moment, wallClock } from "@/lib/format";
import { getDb } from "@/lib/server/db";
import { update, work } from "../../actions";
import { SlotSelect, YourTime } from "./your-time";

/** Options for the lead's time zone. Values are actions for `update`. */
export function TimeZoneOptions({ prefix = "" }: { prefix?: string }) {
  return timeZoneGroups(TIME_ZONE_COUNTRIES).map((g) => (
    <optgroup key={g.name} label={`${prefix}${g.name}`}>
      {g.zones.map((z) => (
        <option key={z.value} value={`timezone|${z.value}`}>
          {z.label}
        </option>
      ))}
    </optgroup>
  ));
}

/** How and when someone agreed. `kind` decides which permission is recorded. */
export function PermissionFields({ kind }: { kind: "permit" | "permit_ai" }) {
  return (
    <>
      <label>
        How did they agree?
        <select
          required
          name="action"
          defaultValue=""
          className="mt-1 w-full rounded-lg border border-muted-foreground bg-background p-2"
        >
          <option value="" disabled>
            Choose one
          </option>
          {Object.entries(CONSENT_METHODS).map(([value, label]) => (
            <option key={value} value={`${kind}|${value}`}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${kind}-note`}>
        When, and what did they say?
        <Input
          id={`${kind}-note`}
          required
          name="note"
          maxLength={1000}
          className="mt-1 border-muted-foreground"
        />
      </label>
    </>
  );
}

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
            <p>{timeZoneLabel(b.timeZone)}</p>
            <YourTime at={b.startsAt.toISOString()} clock={wallClock(b.startsAt, b.timeZone)} />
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
  if (write && !row.permission && !c.suppressed && !c.identityConflict)
    return (
      <section>
        <h2>Record permission to contact</h2>
        <p className="mb-3 text-muted-foreground">
          This lead has not agreed to be contacted, so follow-ups and bookings are off. If they have told you
          yes, record it here. Don’t assume it. This covers contact from your team, not AI calls or marketing
          email.
        </p>
        <form action={update.bind(null, l.id, l.version)} className="grid min-w-0 gap-3">
          <PermissionFields kind="permit" />
          <Button type="submit">Save permission</Button>
        </form>
      </section>
    );
  if (row.permission && !zone && write)
    return (
      <section>
        <h2>Add their time zone</h2>
        <p className="mb-3 text-muted-foreground">
          Follow-ups and meetings use the lead’s clock. Ask where they are, then add it here.
        </p>
        <form action={update.bind(null, l.id, l.version)} className="grid min-w-0 gap-3">
          <label>
            Lead’s time zone
            <select required name="action" defaultValue="" className={select}>
              <option value="" disabled>
                Choose a time zone
              </option>
              <TimeZoneOptions />
            </select>
          </label>
          <label htmlFor="zone-note">
            How do you know?
            <Input
              id="zone-note"
              required
              name="note"
              maxLength={1000}
              className="mt-1 border-muted-foreground"
            />
          </label>
          <Button type="submit">Save time zone</Button>
        </form>
      </section>
    );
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
                ? "This lead has not agreed to be contacted, so calls and bookings are off."
                : "Their time zone is missing."}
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
          <p className="mb-3 text-muted-foreground">Simulated calendar · 30 min · {timeZoneLabel(zone)}</p>
          {slots.length ? (
            <form action={submit} className="grid min-w-0 gap-3">
              <input type="hidden" name="operation" value="reserve" />
              <SlotSelect
                slots={slots.map(({ slotId, startUtc }) => {
                  const start = new Date(startUtc);
                  return { slotId, startUtc, label: moment(start, zone), clock: wallClock(start, zone) };
                })}
                className={select}
              />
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
        <div className="mb-3 text-muted-foreground">
          <p>
            {l.nextActionAt ? `Due ${moment(l.nextActionAt, zone)}` : "No open task"} · {timeZoneLabel(zone)}
          </p>
          {l.nextActionAt && (
            <YourTime at={l.nextActionAt.toISOString()} clock={wallClock(l.nextActionAt, zone)} />
          )}
        </div>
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
              Next follow-up, on the lead’s clock: {timeZoneLabel(zone)}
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

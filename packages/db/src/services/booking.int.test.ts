import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, it } from "vitest";
import { activity, booking, contact, lead, membership, outboxJob } from "../schema";
import { DEMO_WORKSPACE_SLUG, seedDemoData } from "../seed";
import { createTestDb, truncateAll } from "../testing";
import { available, followUp, reserve, simulateConfirmation } from "./booking";
import { change, detail, queue, type Staff } from "./crm";

const { db, close } = createTestDb();
afterAll(close);
let a: Staff, other: Staff, alex: string, sam: string, slot: string;
const zone = "America/New_York";
beforeEach(async () => {
  await truncateAll(db);
  const { workspaces } = await seedDemoData(db, {
    password: "integration-test-password",
    leadCount: 6,
    isolationLeadCount: 4,
  });
  const team = await db.select().from(membership);
  const setter = team.find((m) => m.workspaceId === workspaces[DEMO_WORKSPACE_SLUG] && m.role === "setter");
  const outsider = team.find((m) => m.workspaceId !== workspaces[DEMO_WORKSPACE_SLUG] && m.role === "owner");
  if (!setter || !outsider) throw Error("team missing");
  a = setter;
  other = outsider;
  const rows = await queue(db, a);
  alex = rows.find((r) => r.c.fullName === "Alex Demo")?.l.id ?? "";
  sam = rows.find((r) => r.c.fullName === "Sam Demo")?.l.id ?? "";
  slot = (await available(db, a, zone))[2]?.slotId ?? "";
});
async function qualify(id: string) {
  expect(await change(db, a, id, 1, "stage", "contacted", "Reached")).toBe(true);
  expect(await change(db, a, id, 2, "stage", "verified_qualified", "Verified")).toBe(true);
}
it("scopes tasks, rejects stale edits and removes opted-out contacts from work", async () => {
  const run = (who: Staff, v: number, action: string, when = "2099-02-01T10:00") =>
    followUp(db, who, alex, v, action, when, zone, "Callback");
  expect(await run(other, 1, "schedule")).toBe(false);
  expect(await run({ ...a, role: "reviewer" }, 1, "schedule")).toBe(false);
  expect(await run(a, 1, "schedule", "2001-01-01T12:00")).toBe(false);
  expect(await run(a, 1, "no_answer")).toBe(true);
  expect(await run(a, 1, "answered", "")).toBe(false);
  const task = (await queue(db, a, "scheduled"))[0]?.l;
  expect(task?.stage).toBe("attempting_contact");
  expect(task?.nextActionAt?.toISOString()).toBe("2099-02-01T15:00:00.000Z");
  expect(await queue(db, a, "due")).toHaveLength(0);
  await db
    .update(lead)
    .set({ nextActionAt: new Date(0) })
    .where(eq(lead.id, alex));
  expect(await queue(db, a, "due")).toHaveLength(1);
  expect(await run(a, 2, "complete", "")).toBe(true);
  expect(await run(a, 3, "schedule")).toBe(true);
  expect(await change(db, a, alex, 4, "suppress", "", "Stopped")).toBe(true);
  expect(await run(a, 5, "schedule")).toBe(false);
  expect((await detail(db, a, alex))?.l.nextActionAt).toBeNull();
});
it("requires consent, agreement, correct zone, valid slot, scope and stage", async () => {
  expect(await reserve(db, a, alex, 1, slot, zone, true)).toBe(false);
  await qualify(alex);
  for (const actor of [other, { ...a, role: "reviewer" as const }])
    expect(await reserve(db, actor, alex, 3, slot, zone, true)).toBe(false);
  expect(await reserve(db, a, alex, 3, slot, "UTC", true)).toBe(false);
  expect(await reserve(db, a, alex, 3, slot, zone, false)).toBe(false);
  expect(await reserve(db, a, alex, 3, "invalid", zone, true)).toBe(false);
  await change(db, a, alex, 3, "suppress", "", "Opt out");
  expect(await reserve(db, a, alex, 4, slot, zone, true)).toBe(false);
  expect(await db.select().from(booking)).toHaveLength(0);
});
it("commits one slot, one stage and one confirmation under contention and replay", async () => {
  await Promise.all([qualify(alex), qualify(sam)]);
  const book = (id: string) => reserve(db, a, id, 3, slot, zone, true);
  const result = await Promise.all([book(alex), book(sam)]);
  expect(result.filter(Boolean)).toHaveLength(1);
  const [b] = await db.select().from(booking);
  if (!b) throw Error("booking missing");
  expect(await Promise.all(Array.from({ length: 10 }, () => book(b.leadId)))).toEqual(Array(10).fill(true));
  expect(await reserve(db, a, b.leadId, 3, "different", zone, true)).toBe(false);
  expect((await available(db, a, zone)).some((s) => s.slotId === slot)).toBe(false);
  expect((await available(db, other, zone)).some((s) => s.slotId === slot)).toBe(true);
  expect(await db.select().from(outboxJob).where(eq(outboxJob.type, "booking.confirm"))).toHaveLength(1);
  expect(await simulateConfirmation(db, other.workspaceId, b.id)).toBe(false);
  await Promise.all([1, 2].map(() => simulateConfirmation(db, a.workspaceId, b.id)));
  expect(await db.select().from(activity).where(eq(activity.type, "confirmation.simulated"))).toHaveLength(1);
  const row = await detail(db, a, b.leadId);
  expect(row?.l.stage).toBe("booked");
  expect(await change(db, a, b.leadId, 4, "stage", "no_show", "Too early")).toBe(false);
  expect(row?.appointment?.confirmation).toBe("simulated");
});
it("records a win or loss before the meeting, and a loss frees the time", async () => {
  await Promise.all([qualify(alex), qualify(sam)]);
  const open = async () => (await available(db, a, zone)).some((s) => s.slotId === slot);
  expect(await reserve(db, a, alex, 3, slot, zone, true)).toBe(true);
  const [first] = await db.select().from(booking);
  if (!first) throw Error("booking missing");
  for (const early of ["attended", "no_show", "contacted"])
    expect(await change(db, a, alex, 4, "stage", early, "Too early")).toBe(false);
  expect(await change(db, other, alex, 4, "stage", "lost", "Wrong team")).toBe(false);
  expect(await open()).toBe(false);
  // The worker may be confirming at the same moment. Neither side may fail.
  const [lost] = await Promise.all([
    change(db, a, alex, 4, "stage", "lost", "Cancelled"),
    simulateConfirmation(db, a.workspaceId, first.id),
  ]);
  expect(lost).toBe(true);
  expect(await open()).toBe(true);
  expect(await simulateConfirmation(db, a.workspaceId, first.id)).toBe(false);
  const history = (await detail(db, a, alex))?.history.map((h) => h.event);
  expect(history?.some((e) => e.type === "booked")).toBe(true);
  expect(history?.find((e) => e.note === "Cancelled")?.details).toMatchObject({
    from: "booked",
    to: "lost",
    released: first.startsAt.toISOString(),
  });
  // Someone else takes the freed time, then buys before the meeting. Their meeting stays.
  expect(await reserve(db, a, sam, 3, slot, zone, true)).toBe(true);
  expect(await change(db, a, sam, 4, "stage", "won", "Signed early")).toBe(true);
  expect(await open()).toBe(false);
  const kept = (await detail(db, a, sam))?.appointment;
  if (!kept) throw Error("booking missing");
  await simulateConfirmation(db, a.workspaceId, kept.id);
  expect((await detail(db, a, sam))?.appointment?.confirmation).toBe("simulated");
});
it("lets staff add a missing time zone, then book on that clock", async () => {
  const id = (await detail(db, a, alex))?.c.id ?? "";
  await db.update(contact).set({ timeZone: null }).where(eq(contact.id, id));
  await qualify(alex);
  expect(await reserve(db, a, alex, 3, slot, zone, true)).toBe(false);
  const set = (who: Staff, value: string, note = "Asked on the call", v = 3) =>
    change(db, who, alex, v, "timezone", value, note);
  const west = "America/Vancouver";
  for (const bad of ["", "Europe/London", "Mars/Base"]) expect(await set(a, bad)).toBe(false);
  expect(await set(other, west)).toBe(false);
  expect(await set({ ...a, role: "reviewer" }, west)).toBe(false);
  expect(await set(a, west, " ")).toBe(false);
  expect(await set(a, west)).toBe(true);
  expect(await set(a, west, "Again", 4)).toBe(false);
  const row = await detail(db, a, alex);
  expect(row?.c.timeZone).toBe(west);
  expect(row?.history.find((h) => h.event.type === "timezone")?.event.details).toEqual({
    field: "timezone",
    from: null,
    to: west,
  });
  // A page opened before the change still carries the old clock and is refused.
  expect(await reserve(db, a, alex, 4, slot, zone, true)).toBe(false);
  expect(await reserve(db, a, alex, 4, slot, west, true)).toBe(true);
  const start = (await detail(db, a, alex))?.appointment?.startsAt;
  expect(await set(a, zone, "They moved", 5)).toBe(true);
  expect((await detail(db, a, alex))?.appointment).toMatchObject({ startsAt: start, timeZone: west });
});
it("withholds queued confirmation after suppression", async () => {
  await qualify(alex);
  expect(await reserve(db, a, alex, 3, slot, zone, true)).toBe(true);
  await change(db, a, alex, 4, "suppress", "", "Stop");
  const b = (await detail(db, a, alex))?.appointment;
  if (!b) throw Error("booking missing");
  await simulateConfirmation(db, a.workspaceId, b.id);
  expect((await detail(db, a, alex))?.appointment?.confirmation).toBe("withheld");
});

it("keeps new arrivals out of pipeline and carries the closing-call callback into Follow-up", async () => {
  expect(await queue(db, a, "", "Alex Demo", 0, "contacted")).toHaveLength(0);
  expect(await change(db, a, alex, 1, "stage", "contacted", "Spoke with prospect")).toBe(true);
  expect(await reserve(db, a, alex, 2, slot, zone, true)).toBe(true);
  await db
    .update(booking)
    .set({ startsAt: new Date(Date.now() - 3600000) })
    .where(eq(booking.leadId, alex));
  expect(await followUp(db, a, alex, 3, "schedule", "2099-03-15T10:00", zone, "Revisit budget")).toBe(true);
  const rows = await queue(db, a, "", "Alex Demo", 0, "nurture");
  expect(rows[0]?.nextNote).toBe("Revisit budget");
  expect(rows[0]?.l.nextActionAt).toBeInstanceOf(Date);
});

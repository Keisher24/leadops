import { expect, it } from "vitest";
import { localMinute } from "./booking";

it("rejects clock gaps, repeated minutes and invalid input", () => {
  for (const stamp of ["2026-03-08T02:30", "2026-11-01T01:30", "2026-02-29T12:00", "bad"])
    expect(localMinute(stamp, "America/Toronto")).toBeNull();
  expect(localMinute("2026-01-01T09:00", "Unknown")).toBeNull();
  expect(localMinute("2026-04-05T01:45", "Australia/Lord_Howe")).toBeNull();
});
it("keeps the chosen local hour on both sides of daylight saving", () => {
  expect(localMinute("2026-03-07T09:00", "America/New_York")?.toISOString()).toBe("2026-03-07T14:00:00.000Z");
  expect(localMinute("2026-03-09T09:00", "America/New_York")?.toISOString()).toBe("2026-03-09T13:00:00.000Z");
});

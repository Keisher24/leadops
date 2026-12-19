import { MockCalendarAdapter } from "./calendar/mock";
import { MockExtractor } from "./extractor/mock";
import { MockMailAdapter } from "./mail/mock";
import { describeCalendarContract, describeExtractorContract, describeMailContract } from "./testing";

describeMailContract("MockMailAdapter", () => new MockMailAdapter());
describeExtractorContract("MockExtractor", () => new MockExtractor());
describeCalendarContract(
  "MockCalendarAdapter",
  () => new MockCalendarAdapter({ now: () => new Date("2026-03-02T00:00:00Z") }),
  { fromUtc: "2026-03-02T00:00:00Z", toUtc: "2026-03-07T00:00:00Z", durationMinutes: 30 },
);

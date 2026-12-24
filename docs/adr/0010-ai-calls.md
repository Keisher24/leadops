# 0010 · AI calls behind approval, with a free simulator first

Paid call minutes should not be spent finding basic mistakes. So the rules, the tools and the records come first, with a phone simulator and a fixed script. No AI model, phone or paid service is involved yet.

**Who does what.** A setter requests a call. An owner approves it (`calls.approve`). The worker places it. The caller, which is a script today and can be a language model later, only talks and asks for tools. The server decides whether a tool runs.

**Checks.** At request, at approval and again just before dialling: AI call permission, team contact permission, no opt-out, no identity conflict, a phone number, a time zone, an open lead, no earlier wrong number, and at most two attempts per person. Both permissions are needed because the call can book a meeting with the team. Calls start on weekdays from 9 am to 6 pm on the lead's clock, one at a time per workspace and at most 20 in 24 hours. A call approved outside those hours waits. Permission is checked again before each line the AI says and on every tool that changes the lead.

**Tools.** Each acts on the lead of that call only, and repeating a request returns the first result.

- An answer is saved only if its quote was heard on the call. It never replaces a fact staff verified. Rules then score the lead as before.
- Times come from the calendar, two at a time, inside the lead's day.
- A booking needs an offered time, read back word for word, and a plain yes as the last reply. "Yes, but..." and "maybe" do not count.
- Leads below budget or outside the target profile are not offered a meeting.
- The server itself recognises "stop calling me" and acts on it before anything else is said. Refusing only the AI leaves team contact in place and creates a follow-up.

**When the result is unknown.** If the provider does not answer us, or the worker stops mid-call, the call is parked for an owner. It is never redialled automatically and it uses an attempt. A provider that is only busy is retried, because nothing was dialled.

**Practice runs.** An owner can run a simulated call outside calling hours. The worker refuses that flag for any adapter that is not a simulator.

**Tradeoffs.** Opt-out and clear-yes checks are English word patterns. They lean towards stopping and towards asking again, so some valid replies need a second question. Holidays are not known to the calling hours or the practice calendar. Transcripts are stored with the lead and deleted with it. Real recordings and transcripts need their own notice and retention decision. There is no spending cap yet, because nothing costs money: add one, and a real budget check, with the first paid adapter. A live provider also needs signed webhooks and a lookup for parked calls through `getCall`.

Migration 0009 adds two tables. To roll back, stop the worker and revert the code; the tables can stay.

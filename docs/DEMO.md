# Demo script

About four minutes live. The [video](demo/leadops-demo.mp4) tells the same story in just over two. It is silent with captions, so you can record your own voice over it; [the same captions](demo/leadops-demo.vtt) are a separate file.

## Before you start

1. Run `pnpm db:reset`. **It erases local data** and loads fresh demo leads.
2. Run `pnpm dev` and wait for **Ready**.
3. Open the [demo campaign](http://localhost:3000/f/agency-guide?utm_source=demo&utm_medium=paid_social&utm_campaign=agency_guide) in one tab. In another, [sign in](http://localhost:3000/login) as `setter@demo.leadops.test` with `leadops-demo-password`.
4. Open a second terminal in the project folder for step 5.

## The story

| | Do | Say |
|---|---|---|
| **1. The lead** (50 s) | On the campaign page, select **Claim your free PDF**. Use a made-up name and `jamie@plumbing.example.test`. Choose **Operating with customers**, **$5,000+**, **Within 2 weeks**, **I decide**, **More qualified leads**. For what gets in the way, type `Our leads are poor quality. We lost 8 bookings last month.` Tick the team follow-up box and send. | "Someone clicks an ad and answers a few questions. The link says which campaign they came from. Follow-up is their choice, so nothing is ticked for them." |
| **2. Who to call** (40 s) | In the staff tab open **Leads**, then **Hot**. Open Jamie. | "The team doesn't work down a list. The best fit is on top, and every point is explained. Text review only counts when it can quote what the person wrote." |
| **3. Who not to call yet** (35 s) | Search `Jordan Demo`, then `Casey Demo`. | "Jordan is urgent but below the budget this business needs. Casey isn't sure about budget, so the system asks a person to check. It doesn't guess." |
| **4. The booking** (45 s) | Back on Jamie, log **Call answered** with a note. Choose a time, tick the agreement box and book. Refresh and show **History**. | "The setter can't book without confirming that Jamie agreed. Two people can't take the same slot." |
| **5. The failure** (45 s) | Run `pnpm meta:fixture 900001777` twice. Search Leads for `900001777`. | "Meta can send the same lead twice. It's saved once. If the worker is down, the lead waits and is processed when it returns." |
| **6. The result** (30 s) | Open **Dashboard**. | "The owner sees which campaigns lead to calls and sales. Every rate shows its counts." |

To show recovery live, use separate windows for `pnpm dev:web` and `pnpm dev:worker`. Stop the worker, send the lead, then start it again. The dashboard warning takes a minute to appear.

## Questions you may get

- **Is the AI real?** Not in this demo. A simulator with fixed sentence patterns stands in, so results repeat. The rules decide the score.
- **Does it work with real Meta ads?** The code is written and tested with fixtures. It has not run against a real Page.
- **Would it handle my volume?** On one laptop it took 10,000 submissions at 20 per second without losing any. Production needs its own test.
- **Has it made anyone money?** No business has used it yet. A pilot would measure that.
- **Can my business use other questions or cutoffs?** The form and scoring rules are stored as versioned data, separate from the code. There is no editing screen yet.

Don't call the numbers on the dashboard results. They come from fictional demo data.

## Remake the video

The recorder drives the real app and films it, so it breaks if a step stops working. It needs ffmpeg, Playwright's Chromium and a disposable local database whose name ends in `_demo`, which it erases. It uses port 3100 and takes about four minutes.

```bash
PGPASSWORD=leadops createdb -h localhost -U leadops leadops_demo
pnpm build
DEMO_DATABASE_URL=postgres://leadops:leadops@localhost:5432/leadops_demo pnpm demo:record
```

`DEMO_FAST=1` rehearses the steps without the reading pauses, but still replaces the video and screenshots. The numbers on the closing cards come from [results.json](demo/results.json). Update them with the results files.

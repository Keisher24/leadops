# Feature walkthrough

Longer checks for each part of the app. For a short demo, use [DEMO.md](DEMO.md). Start the app with the [quickstart](../README.md#run-it) first. On an existing checkout run `pnpm install` and `pnpm db:migrate`, or `pnpm db:reset` for fresh demo data, which erases local data.

## CRM

Sign in as the demo owner, open [/app/leads](http://localhost:3000/app/leads), choose Hot and open a name. Compare the rule breakdown with submitted answers. Pick an action, enter a reason and save. Check History and the matching stage in [/app/pipeline](http://localhost:3000/app/pipeline).

At [/app/import](http://localhost:3000/app/import), add one lead or match and check a CSV before saving. Try this synthetic CSV once.

```csv
full_name,email,company,operating_status,primary_goal,business_budget,buy_timeline,decision_authority
Lee Demo,lee-m3@example.test,Sample Studio,active,improve_conversion,2000_4999,now_14d,shared
```

Imported leads have no follow-up consent. No email jobs are queued. See [verification and limits](results/M3.md).

## Written evidence

Open Alex Demo from Leads and refresh after the worker finishes. Under Written evidence, compare the cited obstacle and impact with Submitted answers. To test a fresh lead, put “Our leads are poor quality. We lost 8 bookings last month.” in the obstacle field. The demo policy awards ten points for each matching statement. Owners can retry a failed text review from Update lead with a reason.

The local mock uses limited sentence patterns. Staff should verify budget and purchase readiness. Run `pnpm eval:rules` and `pnpm eval:ai --provider mock` for the [comparison and limitations](results/M4.md).

## Follow-up and booking

1. Sign in as setter or owner. Open Alex Demo in Leads, or submit a new funnel lead with human follow-up permission.
2. Log **no answer**, add a future local time and note, then save. Check **Pipeline → Didn’t answer** and, once due, **Follow-up due**. One task per lead follows its current owner.
3. Log **answered** and leave the date empty to close the callback. The lead moves to **Contacted**. Verify their fit in conversation.
4. Choose an available time, confirm the fictional prospect agreed to the time and zone, and book. Refresh to see **Confirmation simulated** once the worker runs. The simulator offers 30-minute meetings on weekdays from 9 am to 5 pm New York time. No external mail, invitations or calls are sent. Times are on the lead’s clock, with yours in brackets when it differs. Set or correct their time zone under **Update lead**. For a lead added by hand or CSV, first use **Record permission to contact** on their page.
   To close the deal, use **Update lead → Move to Won** or **Move to Lost**, before or after the meeting. Lost frees an upcoming time. Won is final.
5. On a separate lead, use **Mark do not contact** to suppress outreach. Suppression also blocks pending confirmations.

## AI calls (simulated)

No phone rings and no AI model runs. A fixed script talks to a practice lead you choose.

1. Submit the [demo form](http://localhost:3000/f/agency-guide) with a phone number and "Not sure yet" as the budget. Tick both the team and the AI assistant permissions.
2. Sign in as owner and open the lead. Under **AI call**, choose **Vague at first, then books** and request the call. A setter can request one too, but only an owner can approve.
3. Approve it. Outside weekdays 9 am to 6 pm on the lead's clock, use **Run practice call now**. The page updates by itself while the worker is running.
4. Read the transcript. The budget is saved, "maybe" is not accepted as a yes, and the meeting appears on the lead.
5. Try **Says stop calling** with another lead. The lead becomes do not contact and cannot be called again.

Each person can have two AI calls, so use a new lead after that.

## Dashboard, import and Meta leads

1. Open [/app/dashboard](http://localhost:3000/app/dashboard) as any role. Filter by date, campaign or assignee. Rates show their counts, and N/A means there is nothing to divide by.
2. At [/app/import](http://localhost:3000/app/import), choose a CSV of up to 10,000 rows. Match its columns, check the problems, then import in the background. Owners can also export leads there.
3. For a simulated Meta lead, run `pnpm env:setup` if you have not, restart the app, then run `pnpm meta:fixture`, then search Leads for the address it prints. `pnpm meta:fixture 900003123` sends an unrecognized budget, which goes to review. Send the same id twice and no second lead appears.

Problems show under **Needs attention**. The [runbook](RUNBOOK.md) covers each one.

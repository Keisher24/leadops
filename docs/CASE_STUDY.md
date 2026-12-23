# Design decisions

## The problem

A small service business pays for ads, collects leads and calls them in the order they arrived. Good leads wait behind poor ones. Nobody can say which campaign produced customers. LeadOps is a working answer for one fictional marketing agency.

## Rules decide, text review supports

A single AI score is hard to question and can change between runs. Here the score comes from fixed rules over structured answers: fit, budget, timing and authority. The free-text answer can earn up to 20 of 100 points, and only when the review returns an exact quote that the server finds in what the person wrote. It cannot turn an under-budget lead into a qualified one.

Fit, urgency and permission stay separate. Someone can be urgent and still under budget, or a great fit who has not agreed to a call. Missing answers lead to **Needs review**.

On 50 held-out synthetic leads, rules chose the right priority for 44 and simulated text review raised that to 47. One lead was still wrongly marked ready, which missed the 95% precision target, so staff make the final call. See [M4 results](results/M4.md).

## Nothing accepted gets lost, nothing gets sent twice

Networks retry. Meta resends events. Processes crash. Three choices handle this:

- The lead and its follow-up job are saved in one transaction. There is no moment when one exists without the other.
- Each submission, event and guide has a unique key, so a repeat returns the first result.
- An email with an uncertain outcome goes to a person. It is not sent again automatically.

Load tests killed the worker and crashed the database on purpose. They exposed two real defects: a database restart ended the worker, and the main lead list was not using its index. Both are [fixed and measured](results/M6.md).

## One database, simple parts

PostgreSQL holds the data and the job queue. The web app and worker are the only two services. The measured load did not need more, and one database means one backup and one place to look when something goes wrong.

## Fitting another business

Forms and scoring rules are versioned data. Each campaign points to one version of each, and a published version cannot be edited, so old leads keep the rules they were scored under. A new business needs its own questions, cutoffs and points, not a code fork.

Three gaps remain. Publishing a version is a database task because there is no settings screen. A checker that compares a policy with its form exists, but only the tests run it. Some CRM labels and staff checks still use the demo form's questions.

## What a pilot would measure

Two or more setters would sort the same leads with and without LeadOps, in random order. Measure time to sort, agreement with the owner, corrections, time to first contact, and booked and attended calls, each with its count. Until then, time and money saved are goals. The plan is in [EVALS.md](EVALS.md#business-pilot).

## Who did what

The owner set the product scope, tested milestones by hand, gave the feedback that shaped the CRM and approved every merge. AI coding agents wrote most of the code, tests and documents under the rules in [AGENTS.md](../AGENTS.md). The history is in the [pull requests](https://github.com/Keisher24/leadops/pulls?q=is%3Apr).

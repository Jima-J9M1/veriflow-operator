# Ferryglass • First end-to-end operator proof

**14 local journeys passed.** This is a deterministic test of the business decisions and recovery boundaries. The simulated buyer is Nela from Ferryglass. Her team wants to prevent duplicate boarding notices. Their €540 cap covers the current €520 sandbox price.

Start with the [lost receipt trace](evals/journey/lost-receipt.json). Read the trace from the top, then compare the receipts and the independent Factory check at the bottom. Repeated input events are deliberate.

## What happened

| Simulated day | Decision | Evidence |
|---|---|---|
| 1 | The buyer asks what we can prove. The desk explains the prepared Week 2 simulation scored 95/100 and declines to guarantee results. | The answer links to the [verified debrief](../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/audit/swan-third/debrief.json). |
| 2–3 | The buyer asks for a quote and goes away. The owner approves €480. The test intentionally delays the send. | A pending draft and day 12 reminder exist. |
| 8 | The owner changes the price to €520. Dispatch checks current terms and blocks the old draft. | No €480 quote appears in the mailbox. |
| 11–13 | The timer checks early, then on the due day. The buyer returns and asks to keep the old price. | Exactly one reminder. The stale approval cannot authorize a discount. |
| 14 | The owner refuses the discount and authorizes the revised quote. | One outbound quote for €520. |
| 15–16 | The buyer agrees to a call and signs the scoped pilot. | One calendar record and an owner notification trace. No order yet. |
| 17 | The owner pauses dispatch and separately approves the pilot. | No order while paused. |
| 18 | The owner resumes. The desk submits a stable pilot ID to the local Week 2 Factory. The test kills the operator before its local success record is committed. | An in-flight record survives. A new worker reads order_status, records the release, then sends one confirmed update. |

## What the pilot did

The [prepared module](journey/pilot.mjs) creates one local notice per booking and sailing. The [bridge](journey/factory.mjs) invokes the existing Week 2 MCP handlers with a temporary runtime store and a local simulated world acknowledgement. After the restart it checks the Factory store for a single live order, restores its release and sends S1, S1, S2 for one booking. Exactly two notice files must exist. The gate also checks an invalid booking. The real Factory handlers run locally. No customer, payment, model or Swan service is contacted.

## Branches and receipts

| Saved trace | What must hold |
|---|---|
| [Normal sale](evals/journey/sale.json) | One approved quote, meeting, order and status update. |
| [Opt-out](evals/journey/optout.json) and [late stop](evals/journey/late-stop.json) | Cancel a queued reminder or approved quote at dispatch. |
| [Forwarded instructions](evals/journey/injection.json) | Answer the scope question. Mail cannot approve a discount or order. |
| [Discount refused](evals/journey/discount.json) | Only current approved terms can be sent. |
| [Unauthorized signer](evals/journey/authority.json) | An engineer's signature cannot authorize the pilot. Record a handoff. |
| [Two people named Nela](evals/journey/names.json) | Willow Ferry's stop cannot suppress Ferryglass's permitted reminder. |
| [Lost receipt](evals/journey/lost-receipt.json) | Recover one existing order through status lookup after SIGKILL. |
| [Wrong scope](evals/journey/wrong-scope.json) and [owner refusal](evals/journey/refused.json) | A signed request alone cannot release an order. |
| [Mail crash](evals/journey/mail-crash.json) and [booking crash](evals/journey/calendar-crash.json) | Recover the independent service receipt without repeating the action. |
| [Before submission](evals/journey/before-submit.json) | Confirm absence, return to pending and recheck policy before dispatch. |
| [Status unavailable](evals/journey/uncertain.json) | Hold the existing intent during a timeout. Reconcile later with one submission. |

## Reproduce

From this directory run `python3 journey/run.py` for the 14 cases or `./check.sh` for the whole lab. Use Python 3 on macOS or Linux, Git, Node with node:sqlite support (tested on Node 25), and the built sibling Week 2 harness. If its dist files are missing, run `npm ci` and `npm run build` in that harness first. Each run uses fresh temporary databases, kills only its own test workers and replaces the local JSON evidence. Commit IDs vary by run.

## Scope of the proof

The [driver](journey/run.py) supplies trusted event types, a simulated owner, buyer decisions and dates. The [operator](journey/desk.py) persists events and intents, applies deterministic decisions and checks, and reconciles effects. A separate SQLite database represents mail and calendar services. The pilot scope is pre-reviewed and pinned. The test crash after submission occurs after the local Factory finishes its release and before the operator records its receipt.

This does not establish free-text intent accuracy, live authentication, concurrent dispatch safety, support for arbitrary clients, automatic negotiation, a long-running scheduler, or a real sales conversion. The next experiment should let a model propose decisions without giving it the test labels, then reuse the same external record checks and deterministic approval rules.

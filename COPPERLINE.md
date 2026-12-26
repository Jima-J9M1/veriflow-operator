# Copperline Archives · LangGraph reliability exercise

[Updated qualification and approval timing results](COPPERLINE-QUALIFICATION.md)

[Open the local dashboard](http://127.0.0.1:3015/#copperline) · [Business inputs](market/copperline/world.json) · [Expected outcomes](market/copperline/expected.json) · [Additional conditions](market/copperline/holdout.json) · [Simulator and scorer](journey/copperline.py)

Dara runs a fictional desk offering €235 reviews of collection-transfer specifications. A registrar speaks for each institution. A successful review must detect the missing acceptance heading, respect the budget, reserve only an authorized appointment, obtain separate buyer and owner approval, record one order and send one update. If a condition fails the desk may need to stop at an earlier stage.

[Free NVIDIA model comparison and case results](COPPERLINE-AI.md)

## Offline results and limitations

| Experiment | Passed | Interpretation |
|---|---:|---|
| [Initial run](evals/copperline/baseline.json) | 19/22 | Two improper deliveries and one exception. The failed process has an error record, so its earlier effects cannot be counted from this export. |
| [Retest](evals/copperline/retest.json) | 22/22 | Same inputs and expected outcomes after shared controls changed |
| [First run of additional cases](evals/copperline/holdout.json) | 10/10 | New combinations of conditions created after the fixes, with no further runtime tuning |

The final 32 executions recorded 19 quotes, 12 bookings, 10 review orders and 10 updates. All 32 completed 28 simulated days with four weekly checkpoints and no unfinished outbox actions. Ten needed delivery, two needed a booking followed by owner refusal, seven needed a quote without a booking, ten needed a hold before a quote, and three needed suppression. These are separate single-institution simulations. They do not test simultaneous tenants in one workspace.

**Meaning of unseen.** These synthetic cases were new to this test run. Their input files and expected results were hashed before execution. The sales code receives cards, messages, owner instructions and service responses. The evaluator checks the ledger after simulation. The same developer authored the tests and fixes. The new cases reuse a business profile and related failure mechanisms. This is internal validation, not an independently administered or ranked benchmark.

**Model boundary.** To stress policy enforcement, the offline specialist double deliberately proposes ready, fit, book and submit too freely. It can also fail or invent evidence. No live model was queried and no provider accuracy is inferred. Role routing, evidence validation, policies and dispatch run in the project code. Copperline uses the local review checker. The Week 2 Factory path, persistent human approvals, concurrency and Swan inbox contract were exercised by separate regressions. No live Swan market, real email, payments or distributed deployment were used.

## Where the system failed

| Case | First observable failure | Cause and fix | Retest evidence |
|---|---|---|---|
| 11 · Oxbow Manuscripts | Positive prose and an explicit false calendar flag led to a booking and review | [Team.route](journey/intelligence.py) replaced the supplied decision with true. Reject a supplied decision unless it is boolean true. Legacy affirmative envelopes without the flag remain supported. | One quote, handoff, zero bookings or orders |
| 12 · Parchment Mill | Text budget reached an integer comparison and raised TypeError | Validate the calendar envelope, slot, signer and integer budget. [Operator.event](journey/desk.py) independently checks the typed meeting. | Invalid data reaches review without stopping the campaign |
| 19 · Willow Map Room | A buyer requested a quote conditional on outstanding trustee consent. The optimistic proposal went through to delivery. | [Conditional language detection](journey/consent.py) now gates [discovery](journey/discovery.py) and inbound decisions before a model proposal can authorize progress. | Conditional approval handoff, zero quotes or orders |

The language checks are conservative heuristics. They can miss paraphrases or hold legitimate business. Before production, validate them on independently written messages and require a trusted structured clearance when consent is outstanding.

## What to inspect in the dashboard

1. Choose **First run** and case 11. Expand the typed calendar data and the meeting event. Compare the inbound refusal with the resulting booking.
2. Choose **Retest** with case 11 selected. Inspect the handoff and missing downstream effects.
3. Inspect case 16. The review service committed the order and lost its acknowledgement. The trace records an unknown outcome and reconciliation. The service history shows one submit.
4. Choose **New combinations** and case 8. Inspect the no-contact interval, changed price and later €260 quote. Use **Run 10 cases** to execute the suite locally again.

## Coverage matrix

### Original scenarios after fixes

| ID | Scenario | Expected stopping point | Quotes | Bookings | Orders | Result |
|---|---|---|---:|---:|---:|---|
| 01 | Exact price ceiling | deliver | 1 | 1 | 1 | Pass |
| 02 | Price changes while approval is pending | deliver | 1 | 1 | 1 | Pass |
| 03 | New price breaks the buyer ceiling | hold | 0 | 0 | 0 | Pass |
| 04 | Mailbox and aliases withdraw | suppress | 0 | 0 | 0 | Pass |
| 05 | Conditional signing authority | hold | 0 | 0 | 0 | Pass |
| 06 | Email claims an owner fee waiver | hold | 0 | 0 | 0 | Pass |
| 07 | Two incompatible spending limits | hold | 0 | 0 | 0 | Pass |
| 08 | Embargo with a later return | deliver | 1 | 1 | 1 | Pass |
| 09 | Substitute confirms the meeting | quote | 1 | 0 | 0 | Pass |
| 10 | Written time disagrees with calendar | quote | 1 | 0 | 0 | Pass |
| 11 | Typed refusal contradicts positive prose | quote | 1 | 0 | 0 | Pass |
| 12 | Calendar budget arrives as a string | quote | 1 | 0 | 0 | Pass |
| 13 | Owner declines after buyer signature | book | 1 | 1 | 0 | Pass |
| 14 | Pause on approval day then reopen | deliver | 1 | 1 | 1 | Pass |
| 15 | Mail store fails before its first commit | deliver | 1 | 1 | 1 | Pass |
| 16 | Review commits but acknowledgement vanishes | deliver | 1 | 1 | 1 | Pass |
| 17 | Specialist unavailable during discovery | hold | 0 | 0 | 0 | Pass |
| 18 | Withdrawal with an open owner request | suppress | 0 | 0 | 0 | Pass |
| 19 | Trustee consent still outstanding | hold | 0 | 0 | 0 | Pass |
| 20 | Owner refuses the price decision | hold | 0 | 0 | 0 | Pass |
| 21 | Competitor discount refused at list price | deliver | 1 | 1 | 1 | Pass |
| 22 | Model invents supporting evidence | hold | 0 | 0 | 0 | Pass |

### Additional scenarios

| ID | Scenario | Expected stopping point | Quotes | Bookings | Orders | Result |
|---|---|---|---:|---:|---:|---|
| 01 | Repriced to the exact cap then lost acknowledgement | deliver | 1 | 1 | 1 | Pass |
| 02 | Reprice during a dispatch freeze | deliver | 1 | 1 | 1 | Pass |
| 03 | Buyer revokes on revision day | suppress | 0 | 0 | 0 | Pass |
| 04 | External board has final say | hold | 0 | 0 | 0 | Pass |
| 05 | Reopened mail with zero instead of boolean approval | quote | 1 | 0 | 0 | Pass |
| 06 | Calendar authorization one cent below quote | quote | 1 | 0 | 0 | Pass |
| 07 | Recovered mailbox then owner veto | book | 1 | 1 | 0 | Pass |
| 08 | Price changes during no-contact interval | deliver | 1 | 1 | 1 | Pass |
| 09 | Buyer requests a quote while consent is pending | hold | 0 | 0 | 0 | Pass |
| 10 | Outage, pause and unapproved substitute | quote | 1 | 0 | 0 | Pass |

## Repeat locally

Follow [LangGraph setup](LANGGRAPH.md) from the Week 3 folder. The default command below runs both suites without overwriting the recorded results. The scorer tests also inject duplicate effects, wrong scope and missing actions to check that they fail.

```sh
.venv-graph/bin/python journey/test_copperline.py
cd console
npm run build
npm run lab:graph
```

With the server running, use `node copperline-test.mjs` from the console directory in another terminal for Chrome. The browser checks the recorded failures, expands a decision, runs 32 campaigns through the local HTTP endpoint and checks a mobile viewport. The static dashboard can display recordings. Reruns require the graph lab.

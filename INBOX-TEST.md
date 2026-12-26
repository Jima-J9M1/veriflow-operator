# VeriFlow inbox rehearsal · December 24

**Local result** — Riverbend received one €155 quote, reserved one call and received one update. The simulated printer saved one list containing “B9” (row B, seat 9) and “G7” (row G, seat 7). The original €180 approval arrived too late and produced no quote.

[Recorded event outcomes, receipts and order reference](evals/inbox-rehearsal.json) · [Customer story](FOOTLIGHT.md) · [Relay setup and limits](RELAY.md)

## Where the new connection runs

Relay envelope → [durable inbox](journey/swan_operator.py) → [LangGraph worker](journey/swan_worker.py) → [authenticated local event adapter](journey/inbox_market.py) → VeriFlow discovery, research, planner and approvals → dispatch → local service receipts.

The worker uses a graph per event, separate from the daily simulation graph. SQLite stores business state, receipts and processing outcomes across restarts. The local driver supplies independent source records for one buyer per session, the owner and the signature service. Buyer text cannot grant owner approval. In the rehearsal, the starting records already identify Riverbend and Ivo, its signer. The rehearsal uses the [revised Research assessment](EXAMPLE-REVIEW.md) and exact prompt matches from the archived model journals. It does not make new provider requests.

| Day | Inbox event | Actual result |
|---|---|---|
| 1 | Uma sets the service price | €180, revision 1 |
| 2–3 | Riverbend requests a price within €195 and provides a worked example | One clarification question, then a pending price request |
| 4 | Restart, then Uma changes the price | €155, revision 2. A delayed revision 1 approval goes to review |
| 5 | Uma approves the new quote and the buyer confirms a time | One €155 quote and one reservation for day 12 at 16:20 UTC |
| 6 | Signature service confirms the current scope | No production before Uma's separate approval |
| 7 | Production approval is queued, the worker restarts and the approval is delivered again | One printer submission and one update. The duplicate creates no further work |

## Additional tests

The [worker tests](journey/test_swan_worker.py) exercise the full path, a forged approval, stale pricing, a queued withdrawal, pause and refusal, a crash immediately after the printer commit, a timeout before commit, a stopped session, a missing adapter, session separation and a separate background process.

After a simulated crash, the reopened worker queried the saved printer order without resubmitting. When a timeout happened before saving, the worker queried the order first, then retried with the original reference after confirming absence. A withdrawal queued behind approval ran first and suppressed the waiting work. An event received during a pause requires reconfirmation.

## Reproduce locally

Run from the Week 3 directory. The rehearsal creates a temporary workspace and rewrites only the synthetic report.

```sh
.venv-graph/bin/python journey/inbox_rehearsal.py
.venv-graph/bin/python journey/test_swan_worker.py
.venv-graph/bin/python -m unittest discover -s journey -p 'test_*.py'
```

## External readiness

The rehearsal passed envelopes directly to the same Python operator used by the relay. The background process test verified that an unbound event goes to review. The Node listener passed syntax checking. No live listener, world tools, email or payment was used. Swan listed the endpoint as active with zero runs. The assigned catalogue did not expose an operator practice market. The actual external session-to-service adapter remains unverified and unconfigured. A ranked run would be premature.

## 25 December · Unfamiliar language and continuity

In an offline rehearsal a buyer asked about transfers instead of cancellations. The exact prompt was absent from the discovery journal. Two consecutive worker calls raised KeyError on that same event. The replay provider now raises a specific MissingReplay hold. Discovery records a handoff, and the operator can process a later clock tick. In Engineering Atlas, choose Week 3 → Experiment → unfamiliar request.

The watch worker records a retry in SQLite on TimeoutError or ConnectionError, with delays of two and four seconds. Host time schedules retries. The business clock remains virtual. Other sessions can advance. Within the affected session, a candidate withdrawal takes priority, later ordinary work waits, and the outbound queue pauses. After a third failure or an unexpected application exception, inspect outbound_holds and reconcile the service ledger before resuming. Database errors still reach the supervisor. Single-step diagnostics propagate unexpected errors.

See journey/test_continuity.py and journey/test_delivery.mjs. These checks exercise trusted local bindings and simulated services. The default watch command has no live market binding. A safe review does not establish that a model understands transfers.

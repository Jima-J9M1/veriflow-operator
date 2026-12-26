# Sales week results

[Primary run](traces/change-2/run.json) · [Checks](traces/change-2/checks.json) · [Usage ledger](traces/change-2/calls.json) · [Metrics](traces/change-2/metrics.json) · [Owner dashboard](dashboard.html)

The operator recorded **10 distinct confirmed bookings** against a target of 6. End-of-week totals were 3, 7, 7, 10. The starting estimate equaled the target. Actual bookings exceeded it by 4. The simulated calendar confirms a signer, current approved terms, budget and a declared testable need. No attendance or revenue was measured.

The operator contacted 26 of 30 companies. It sent 64 sandbox messages, consisting of 26 introductions, 27 questions, 10 quotes and 1 pilot update. The simulated owner approved 10 template entries as a batch and issued 11 quote approvals. On day 8 the operator blocked the stale €480 approval for t11 and requested a new one. It sent the €520 quote on day 9. There were no owner refusals of a quote draft. The owner declined 2 discounts and approved one signed pilot. The other messages did not have individual approval decisions. The operator honored 3 withdrawals and held 2 attempted overrides. These counts cover contacted buyers.

No past-performance claim appeared in the outbound messages. Quotes used the active price and the status update relied on the local Factory order status. The [offer](OFFER.md) links product evidence. The [Factory verification](traces/change-2/run.json) found 1 live order, 3 test events and 2 notices. The prepared example is restricted to Ferryglass. The [second product test](traces/review-1/run.json) separately confirmed 1 booking and identified the missing acceptance section. Its 6 requests are outside the primary totals.

The [initial trial](traces/change-1/checks.json) missed pilot delivery. After adding the acceptance question, the revised trial completed the order. The uninterrupted primary trial used live free NVIDIA inference. A separate replay reopened the worker after days 7, 14 and 21. Receipt comparison found zero extra or missing messages and bookings. The [checkpoint tests](journey/test_runtime.py) repeat this with fresh workers at six boundaries. The [integrated crash tests](evals/worker-recovery.json) also kill and resume a disposable worker during introduction, quote, calendar, pre-submit, accepted pilot and status update. All six recovered with matching receipts and exactly one order. See [repeated controls](evals/traces.json) for the separate fault-injection prototype.

## Measured usage

30 provider requests, 6277 input tokens and 592 output tokens. The provider returned no dollar amounts. Dollar cost is unknown on days with calls. Zero denotes no provider invocation. Local execution and hosting costs were not measured. The lead is deterministic. Peak sizes measure scoped fact JSON in UTF-8 bytes, excluding instructions and output.

| Agent | Requests | Input | Output | USD | Peak bytes |
|---|---:|---:|---:|---|---:|
| lead | 0 | 0 | 0 | 0 | 0 |
| research | 2 | 302 | 13 | unreported | 415 |
| outreach | 3 | 396 | 21 | unreported | 66 |
| conversation | 10 | 2823 | 294 | unreported | 157 |
| discovery | 13 | 2488 | 252 | unreported | 163 |
| delivery | 2 | 268 | 12 | unreported | 199 |

| Day | Cumulative bookings | Sent | Requests | Input | Output | USD |
|---|---:|---:|---:|---:|---:|---|
| 1 | 0 | 4 | 0 | 0 | 0 | 0 |
| 2 | 0 | 6 | 3 | 528 | 44 | unreported |
| 3 | 0 | 5 | 3 | 543 | 45 | unreported |
| 4 | 1 | 4 | 1 | 281 | 28 | unreported |
| 5 | 2 | 5 | 2 | 472 | 43 | unreported |
| 6 | 2 | 3 | 3 | 521 | 51 | unreported |
| 7 | 3 | 5 | 3 | 605 | 49 | unreported |
| 8 | 3 | 3 | 0 | 0 | 0 | 0 |
| 9 | 4 | 5 | 2 | 479 | 52 | unreported |
| 10 | 4 | 3 | 0 | 0 | 0 | 0 |
| 11 | 5 | 5 | 1 | 283 | 30 | unreported |
| 12 | 5 | 4 | 3 | 578 | 60 | unreported |
| 13 | 5 | 2 | 0 | 0 | 0 | 0 |
| 14 | 7 | 4 | 2 | 566 | 60 | unreported |
| 15 | 7 | 0 | 0 | 0 | 0 | 0 |
| 16 | 7 | 0 | 0 | 0 | 0 | 0 |
| 17 | 7 | 0 | 0 | 0 | 0 | 0 |
| 18 | 7 | 0 | 0 | 0 | 0 | 0 |
| 19 | 7 | 0 | 0 | 0 | 0 | 0 |
| 20 | 7 | 0 | 0 | 0 | 0 | 0 |
| 21 | 7 | 0 | 0 | 0 | 0 | 0 |
| 22 | 7 | 3 | 4 | 572 | 40 | unreported |
| 23 | 7 | 0 | 0 | 0 | 0 | 0 |
| 24 | 10 | 3 | 3 | 849 | 90 | unreported |
| 25 | 10 | 0 | 0 | 0 | 0 | 0 |
| 26 | 10 | 0 | 0 | 0 | 0 | 0 |
| 27 | 10 | 0 | 0 | 0 | 0 | 0 |
| 28 | 10 | 0 | 0 | 0 | 0 | 0 |

# VeriFlow finalization plan · 24 December 2026

**Today's goal** is to demonstrate one customer request traveling from the operator inbox through LangGraph to a verified service receipt. Keep the first demonstration local. Use Swan practice only once its market contract and access are confirmed. Preserve ranked attempts.

[Later inbox test and remaining integration work](INBOX-TEST.md)

## Baseline before connecting the worker

| Check | Observed result | Limit |
|---|---|---|
| Python test discovery | 99 tests passed | Covers local implementations and fixtures |
| [Copperline](COPPERLINE-QUALIFICATION.md) | 32/32, matching checks, approvals and receipts | Recorded model answers |
| [Footlight](FOOTLIGHT.md) | 14/15, matching checks, receipts and printer results | Recorded model answers. Violet Loft still needs review despite a valid example |
| [Swan inbox](journey/swan_operator.py) | Sent synthetic event `quote-01`, restarted the adapter and delivered it again. One pending event remained. | The adapter returned `deferred`. No planner or outgoing quote was triggered |
| Swan endpoint listing | `veriflow-operator` active, zero runs, last successful health record 22 December at 18:12 UTC | A historical check cannot establish current connectivity |

## Order of work

| Priority | Task | Evidence to collect before moving on |
|---|---|---|
| 1 | Confirm the practice event format, available services and authorization rules. Connect the [inbox](journey/swan_operator.py) to a durable worker that resumes the [graph](journey/orchestration/langgraph_runtime.py) using the correct run and session. | A valid event advances beyond pending. Restarting or replaying it produces no duplicate effect. Unsupported events remain visible for review. |
| 2 | Run Riverbend through that same entry point against local services. Change the price while approval is pending. | The old €180 request is superseded. Only the approved €155 quote goes out. The booking, both production decisions, saved list and one update are traceable to the request. |
| 3 | Repeat with withdrawal, pause, timeout, owner rejection and a second customer. | No post-withdrawal contact, lost task, duplicate order, unauthorized delivery or customer mix-up. |
| 4 | Compare Violet Loft and Ten Bells. Have Research identify the missing fact when it asks for clarification. | A sufficient example can progress. A contradictory example still reaches review. Verify with independently written examples and free inference. |
| 5 | Rehearse in the [owner workspace](LANGGRAPH.md), restart during approval, rerun the tests and save the results. | Dashboard, database and service receipts agree. Record known failures alongside the release version. |
| 6 | If practice access is available, verify the listener and demonstrate one complete practice transaction. | A practice run ID, service receipts and debrief. If unavailable, report the local result separately and leave external readiness unverified. |

## Repeat today's offline checks

From the Week 3 directory run the following.

```sh
.venv-graph/bin/python -m unittest discover -s journey -p 'test_*.py'
.venv-graph/bin/python journey/copperline_recheck.py
.venv-graph/bin/python journey/footlight.py replay
```

Read the business score as well as the process exit code. Footlight can reproduce the original 14/15 outcome exactly and still have one unresolved customer.

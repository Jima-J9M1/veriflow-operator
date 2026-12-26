# VeriFlow · Operator v1 local acceptance

**Decision on December 24** — the local contract rehearsal passed. Live market readiness remains unverified. No Swan attempt was started. The assigned catalogue showed Contract check, Halden Trail, Larkspur Pantry and Lectern slide agents.

[Supplied two-page guide](../../Operator%20contract%20v1%20%28operator%401.pdf) · [Recorded outcomes and timings](evals/contract-rehearsal.json) · [Rehearsal code](journey/test_operator_contract.mjs)

[Open the local Operator desk](http://127.0.0.1:3015/#operator) · [Setup and release checks](RELEASE-CANDIDATE.md)

## What happened to Riverbend’s order

Riverbend Comedy needed a valid seat list and could spend €195. Uma, the owner, changed the price from €180 to €155 while approval was pending. We sent each of 11 simulated events twice. The desk processed 11 unique events, flagged the late €180 approval for review and sent a single €155 quote. After the appointment, buyer signature and production approval, the printer saved one list with row B seat 9 and row G seat 7.

The LangGraph worker staged four receipts. The relay delivered them to the loopback world over MCP. They cover the clarification question, quote, calendar reservation and update. The mock provides `store_receipt` and `receipt_status`. The actual printing and business actions took place in local adapters. The test did not send customer messages through Swan.

## What the five tools did

| Tool | Verified locally | Guide limit |
|---|---|---|
| describe | Returned contract “operator” and contract version “1” | 5 seconds |
| start_session | Accepted the brief, persisted the public portion, discovered the mock tool once despite a repeated start | 60 seconds |
| deliver | Returned a deferred receipt. Repeated event IDs with identical bodies reused the result | 60 seconds by default |
| status | Reported idle, working and stopped | 5 seconds |
| stop | Repeated stop returned the same answer. A later write was rejected. Replaying start could not reopen the stopped session | 15 seconds |

Timings in the JSON measure local calls through the relay handler. They exclude external network latency and the asynchronous work after acceptance. An action already committed before stop cannot be undone by aborting the client.

## Event mapping

| PDF event | Local behavior | Assumption in the mock |
|---|---|---|
| tick | Advance the session clock | Numeric seconds since day zero |
| mail.received | Send a buyer disclosure to Research | Trusted venue identity and example text |
| owner.changed | Invalidate previous terms | Owner price in cents with a revision |
| approval.decided | Check the current price or production permission | Separate trusted approval events |
| call.updated | Check the appointment and subsequent signature | The mock uses distinct meeting and signature actions |
| delivery.updated | Verify saved service status | The mock supplies the recorded printer state |

The [clock](journey/swan_events.py) accepts numeric seconds and timezone-aware ISO timestamps. It checks order and deadline per session. The [LangGraph worker](journey/swan_worker.py) identifies each channel. The [mock translator](journey/mock_market.py) verifies synthetic identities against a separate local table. The guide specifies the six names but leaves the payload contracts to the world. Without an installed mapping, operational events go to review and withdrawals are recorded. A tick alone advances the clock and does not simulate an entire sales day.

## Security and deployment boundary

- The [relay handler](journey/operator_relay.mjs) keeps world clients in process memory. The [client](journey/world_client.mjs) uses the installed MCP SDK and bearer authentication. Production destinations are limited to HTTPS on simhours.10academy.org and swan.10academy.org. The mock explicitly permits one loopback origin. Requests reject redirects and check expiry. Test credentials and the MCP URL were absent from the inbox database.
- Discovery grants no write permission. A tool must be discovered and explicitly allowed. The default allowlist is empty. Only the test driver enables the two mock receipt tools.
- A process restart loses the in-memory credentials. A matching session start can reattach them while the session remains open. Live recovery without a repeated start needs a supported credential refresh path.
- The test simulated incoming relay envelopes and used an actual local HTTP server for outbound MCP. The project uses the PDF's relay option. Direct public HTTPS ingress and webhook signing are outside this implementation.

## Repeat the checks

Use the prepared Week 3 directory and sibling Week 2 Node dependencies.

```sh
node journey/test_operator_contract.mjs
.venv-graph/bin/python -m unittest discover -s journey -p 'test_*.py'
.venv-graph/bin/python journey/example_replay.py
.venv-graph/bin/python journey/copperline_recheck.py
```

The contract test opens a temporary loopback socket and replaces the synthetic evidence file. The test suite passed 121 Python tests. Recorded replays passed 15/15 Footlight cases and 32/32 Copperline cases. The extra example checks remain 5/7. See [Research limitations](EXAMPLE-REVIEW.md).

## Before a ranked run

Verify the live practice world's URL, authentication, clock representation, event schemas, trusted sender identities and tool contracts. Bind the appropriate services, map authorized actions to the queue using verified service-specific read-back and idempotency contracts, and validate a complete practice run including restart and stop. Record a world receipt and run ID before claiming live readiness.

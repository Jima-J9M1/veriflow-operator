# VeriFlow operator desk · Local release candidate

This build demonstrates one simulated order. No Swan attempt, customer communication, live payment or paid model is required. Keep both project folders side by side when extracting the release.

## Run the demonstration

Use Node 25 with npm and Python 3.14. From the extracted archive root, install the sibling harness dependencies for its MCP client, then build the dashboard.

```sh
(cd 2026-12-14-trp2-week-2-the-verified-delivery-harness/harness && npm ci --ignore-scripts && npm run build)
cd 2026-12-21-trp2-week-3-operator-agent
python3.14 -m venv .venv-graph
.venv-graph/bin/python -m pip install -r journey/orchestration/requirements.txt
cd console
npm ci
npm run build
npm run lab:graph
```

Open [Operator desk](http://127.0.0.1:3015/#operator) and choose **Run local test**. Wait for **Fresh local result**. Select the €180 approval, then the €155 approval. Compare the outgoing actions. Select **Verify the list** to see the final seats. Expand **Inspect input and output** for the event and worker result. The explanations are written for this fixed case. The lab returns a completed run, without streaming intermediate states.

## What the checks demonstrate

| Check | Observed result | Scope |
|---|---|---|
| Python discovery | 121 passed | Includes concurrent SQLite deliveries and worker runs |
| Node delivery tests | 4 passed | Supervisor retry, default permissions, lease recovery and session holds |
| Duplicate events | 11 unique events from 22 deliveries | Stale approval went to review. The €155 quote was the only quote |
| Concurrent intake | 72 deliveries from six threads, 24 distinct ticks across two runs, four workers draining | Identical event names in different runs stayed separate |
| Five-minute service outage | First successful save at simulated second 303 | Retry delay doubles from one second to a maximum of 60 seconds |
| Lost reply | At second 304 a lookup confirmed the saved quote | Four saved actions in total. A write after stop was blocked |
| Dashboard | Next.js build and headless Chrome passed | Desktop rerun and 390-pixel mobile viewport inspection |

The seven business days and the outage use separate simulated clocks. The [worker](journey/swan_worker.py) stages each receipt in the same SQLite transaction as its inbox result. The local service ledger is separate. The crash test rolls back staging, reopens the databases and replays the event to recover the saved receipt. The [relay](journey/operator_relay.mjs) opens the queue for authorized sessions and checks prior writes before retrying. The [loopback test](journey/test_operator_contract.mjs) recreates the relay twice and replays session start with the original test credentials. Full machine recovery and unattended credential renewal remain untested.

Run from the Week 3 directory in a second terminal with the lab running and Chrome installed.

```sh
.venv-graph/bin/python -m unittest discover -s journey -p 'test_*.py'
node --test journey/test_delivery.mjs
node journey/test_operator_contract.mjs --json
node console/operator-test.mjs
```

## Before a live submission

1. Obtain a practice market with trusted identities, payload schemas and the service catalogue. The production client starts with no write tools allowed.
2. Bind the live market to the worker and relay. The rehearsal mirrors completed sandbox receipts. For external actions the binding must stage authorized intents before any remote effect and recheck consent and current terms before dispatch.
3. Verify keyed writes and authoritative read-back per service. Without a matching record or confirmed absence, the queue retries lookup and later messages wait. Add operator escalation for persistent conflicts and recovery of expired credentials.
4. Validate restart, cancellation and a lost reply in practice. Capture a run ID and service receipts before considering a ranked attempt.

See the [contract mapping](OPERATOR-V1.md), [recorded evidence](evals/contract-rehearsal.json) and [remaining reasoning limitations](EXAMPLE-REVIEW.md).

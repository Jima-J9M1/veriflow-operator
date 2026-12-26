# VeriFlow on Sim Hours

[December 25 practice results, listener and readiness gaps](MARKET-WEEK.md). The earlier notes below describe the default listener.

The registered endpoint is `veriflow-operator` on `operator@1.0.0`. It uses the outbound MCP relay at https://simhours.10academy.org/api/mcp/relay. The [official contract check](evals/swan-operator-check.json) passed all ten rules. The file omits the endpoint ID.

[December 24 operator v1 implementation and local tests](OPERATOR-V1.md)

## Current limits

The listener starts a local LangGraph worker. The default worker has no authorized external service bindings. It records withdrawals and routes other events to review. It cannot yet run an external sales shift. [Local end-to-end results](INBOX-TEST.md) cover the event path with a configured simulated buyer and services.

## Start the listener

From the Week 3 directory, run the following commands with the sibling Week 2 harness built and its dependencies installed. Use one listener for this endpoint. Keep the machine awake. Ctrl+C stops polling.

```sh
.venv-graph/bin/python journey/test_swan_operator.py
.venv-graph/bin/python journey/test_swan_worker.py
node journey/swan_relay.mjs
```

The local `.env` contains SWAN_RELAY_URL and SWAN_RELAY_KEY. Keep permissions at 0600. The source archive excludes credentials and session data. The Next.js dashboard and this listener run separately.

## Event flow

1. The [listener](journey/swan_relay.mjs) authenticates with the Week 2 MCP relay client, polls the inbox and passes one envelope to the [Python adapter](journey/swan_operator.py).
2. Describe returns endpoint metadata. Start session saves the brief and goal with credential fields removed. The envelope run ID separates runs. Calls without an envelope run ID use a separate contract-check namespace.
3. Deliver records events by session and event ID, checks text for withdrawal language and returns a deferred receipt. Status reports working, idle or stopped. Stop persists across restarts and prevents new deliveries in that session.
4. The adapter commits the result in traces/swan/state/operator.sqlite before acknowledging the message. Retries can reuse the stored reply. Reusing an ID with different content produces an error.

5. A [separate worker](journey/swan_worker.py) checks the persisted inbox on startup and every half second. The processing record and final inbox disposition commit together. Stopped sessions are skipped. The worker requires the project's graph virtual environment.
6. A trusted local binding supplies the session's [market adapter](journey/inbox_market.py), including its account, service, and independent checks on who issued each event. The [rehearsal](journey/inbox_rehearsal.py) uses synthetic source records. Never use those records to authenticate real events.

## Recovery and dispatch

The worker accepts a trusted local binding with a committed_receipts method. In the loopback rehearsal the binding reads the session’s local service ledger. The worker records the receipt, event outcome and inbox disposition in a single transaction. The ledger itself commits separately. Replay recovers its receipts using stable service identifiers. See [crash tests](journey/test_receipt_commit.py).

The relay checks the outbound queue every half second when both keyed storage and lookup tools are explicitly authorized. The production allowlist remains empty. Outbound work keeps status at working. A local key with different contents puts that session in outbound_holds for manual investigation. Inspect the original service record and processing result before resolving a hold. A missing or conflicting remote confirmation causes a lookup retry with delay capped at 60 seconds. Stop prevents new dispatch. A network call already committed by the service may still have succeeded.

The [supervisor](journey/worker_supervisor.mjs) restarts a failed Python worker after one second, doubling the delay up to 30 seconds. This requires the Node process to keep running. A host restart still needs an external process manager and supported credential recovery.

## Remaining integration

The assigned catalogue checked on December 24 did not show an operator practice market. The operator contract describes the outer session and delivery tools. Connecting a real world still requires its event schema, service permissions, virtual clock, credentials and receipt mapping. The inbox strips credentials. The Node relay retains a scoped world client in memory for discovery. Live recovery after a restart still needs credential refresh. The current worker holds a local SQLite transaction through each short local graph invocation. Do not perform remote inference or remote effects under that lock. Introduce a claim with expiry and a stop check before effects for remote work.

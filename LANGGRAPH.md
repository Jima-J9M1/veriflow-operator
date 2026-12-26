# Running VeriFlow with LangGraph

The [owner workspace](http://127.0.0.1:3015/#workspace) uses a local LangGraph process when started with `npm run lab:graph`. Use synthetic inputs. The graph sequences the work, SQLite stores business decisions and receipts, and Python controls what effects are allowed.

## Try a complete approval cycle

1. Start a new campaign with the default single buyer, €480 price and manual review. If you have a saved browser campaign, export it before returning to setup.
2. At day 5 inspect the buyer's request. The last completed day is 4. The quote is still pending. Decline the discount and send the list price to continue.
3. At day 7 inspect the signed pilot. The last completed day is 6. Reload the page. Approve or decline the pilot independently from the price.
4. At day 28 inspect Decisions, Messages and Factory. The approving path should show one booking, one simulated pilot and one update. Export the run before replacing the browser copy. The export includes a private session identifier. Keep it local.

## Start from the Week 3 directory

For a fresh environment use Python 3.14, the pinned graph dependencies and the prepared sibling Week 2 harness. See [the operator setup](README.md) for the harness build. With the environment and console already built, only the last command is needed.

```sh
python3 -m venv .venv-graph
.venv-graph/bin/python -m pip install -r journey/orchestration/requirements.txt
cd console
npm ci
npm run build
npm run lab:graph
```

The lab binds to 127.0.0.1 on port 3015. Stop it before starting another server on this port. The original `npm run lab` uses the custom runner unless VERIFLOW_ENGINE is set. Start a new campaign when changing engines. The custom replay remains available without graph dependencies.

## Where work happens

```mermaid
flowchart TD
    Start[Acquire workspace day lock] --> Gate[Check pause and optional test review]
    Gate --> Owner[Apply owner changes]
    Owner -->|Active| Approvals[Validate quote and pilot decisions]
    Approvals -->|Missing owner input| Wait[Persist IDs and interrupt]
    Wait -->|Resume with matching IDs| Approvals
    Approvals -->|Ready| Replies[Dispatch and process replies]
    Replies --> Plan[Plan work and save daily checkpoint]
    Owner -->|Scheduled pause| Plan
    Plan --> EndDay[Release day lock]
```

- [Cycle.step](journey/sales.py) pins the selected engine in the business ledger. The [graph](journey/orchestration/langgraph_runtime.py) loads on demand. It also drives the 28-day sales replay, scheduling worlds, Atlas and Breakwater. Those simulations have their own market and owner scripts. The six authored Swan incidents remain separate evaluation material.
- [Campaign.request](journey/workspace.py) binds each owner choice to its session, profile, terms, day, buyer and requested work. Only opaque request IDs enter the graph's owner interrupt. The workspace checks saved decisions, buyer eligibility and current signature or pending quote before resuming. Declines are recorded. A partially answered group waits again before sending.
- [Runtime.permitted](journey/runtime.py) and [Operator._drain](journey/desk.py) enforce policy, dispatch and reconciliation. A graph checkpoint does not grant permission. A graph restart can re-enter a node, so stable event IDs and provider receipts still matter.
- For the graph workspace the browser keeps its latest result and decision history. The server stores each campaign in `traces/workspace/state/<session>/`. The files include a profile digest, graph.sqlite, desk.sqlite, services.sqlite and learning.sqlite. The browser can resume a saved review after reopening the server. Repeating the latest recorded answers returns the cached result. A lost connection during an approval does not authorize the next approval. A disconnected first launch may leave an unreferenced local session. There is no automatic expiry or authenticated account recovery.
- A workspace response is saved at an owner wait or completion. A machine crash between business effects and saving the workspace response may require manual reconciliation. The crash suite exercises the sales runner, not every interruption point in the browser. The owner workspace uses simulated delivery. No production payment, messaging, distributed locking or live Swan market execution has been verified. The [relay](RELAY.md) still records deferred events separately.

## Repeat the checks

Run these offline from the Week 3 directory. The two replay commands compare against stored sales receipts.

```sh
.venv-graph/bin/python journey/sales.py replay 2 --engine langgraph
.venv-graph/bin/python journey/sales.py replay 1 --product review --engine langgraph
.venv-graph/bin/python journey/test_graph_workspace.py
.venv-graph/bin/python journey/test_orchestration.py
VERIFLOW_ENGINE=langgraph .venv-graph/bin/python journey/test_scheduling.py
VERIFLOW_ENGINE=langgraph .venv-graph/bin/python journey/test_atlas.py
VERIFLOW_ENGINE=langgraph .venv-graph/bin/python journey/test_breakwater.py
```

With the graph lab running, from the console directory run `VERIFLOW_ENGINE=langgraph npm run test:workspace` in a separate terminal with Chrome installed. The [paired recovery record](evals/graph-readiness.json) covers one replay per engine and product, approval restart and six simulated crash points per engine. Use the [earlier comparison](ORCHESTRATION.md) for the original timing experiment. A single run is not a speed benchmark.

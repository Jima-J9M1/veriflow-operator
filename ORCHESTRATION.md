# VeriFlow orchestration comparison

[Current LangGraph workspace and runtime instructions](LANGGRAPH.md)

**Original benchmark decision for Week 3 — Keep the custom Python coordinator as the default.** Both runners reached the same customer outcomes and recovered from the tested crashes. LangGraph made the pause and resume points explicit but added startup time, Python memory and a separate checkpoint database. The highest priority for the staff market is still connecting deferred events to the planner and service adapters. See [remaining integration](RELAY.md).

[Benchmark data](evals/orchestration.json) · [Benchmark runner](journey/compare_orchestration.py) · [Custom adapter](journey/orchestration/custom.py) · [Graph adapter](journey/orchestration/langgraph_runtime.py) · [Approval tests](journey/test_orchestration.py)

## What changed

Both paths execute the same [sales stages](journey/sales.py), specialist decisions, policies, SQLite business records, dispatch checks and receipt reconciliation. The experiment changes who advances the day. Each runner works in a fresh temporary directory. The ordinary sales CLI imports no LangGraph dependencies.

```mermaid
flowchart TD
    Day[Next simulated day] --> Python[Custom Python step]
    Day --> Graph[LangGraph StateGraph]
    Python --> Gate{Review pending?}
    Graph --> Gate
    Gate -->|Yes| Wait[Save request identity and wait]
    Wait -->|Resume and recheck terms| Owner
    Gate -->|No| Owner[Apply owner timeline]
    Owner --> Pause{Dispatch paused?}
    Pause -->|No| Decisions[Process scripted approvals]
    Decisions --> Replies[Drain outbox and process receipts]
    Replies --> Plan[Plan day and save checkpoint]
    Pause -->|Yes| Plan
    Plan --> Next[Next day or final report]
```

The optional review test creates a waiting point before day 9. Custom Python persists the request identity in SQLite. LangGraph uses a persistent thread with an [interrupt and resume](https://docs.langchain.com/oss/python/langgraph/interrupts). The resume signal lets the simulated owner script continue. Only the trusted owner workflow can authorize the quote. In both cases, the final send still goes through normal policy checks. The regular campaign runs without this extra test gate.

The graph wraps five stages and one conditional route. Its [checkpointer](https://docs.langchain.com/oss/python/langgraph/persistence) stores the day, phase and optional review account. The business database remains authoritative for customers, prices, approvals and receipts. The single writer runs specialist calls inside the existing stages. This test does not measure parallel agent execution.

## Observed results

Five timed runs per engine and product, alternating which engine runs first. Medians below were recorded on Apple silicon, Python 3.14.1, LangGraph 1.3.6 and langgraph-checkpoint-sqlite 3.2.0. The [recorded data](evals/orchestration.json) includes every day's duration, outcome checks, prompt sequence fingerprints and receipt fingerprints.

| 28 simulated days | Custom Python | LangGraph |
|---|---:|---:|
| Software change · loop | 646.83 ms | 677.55 ms |
| Software change · setup | 3.74 ms | 289.16 ms |
| Software change · total wall time | 848.36 ms | 1,266.70 ms |
| Software change · peak Python RSS | 33.78 MiB | 94.42 MiB |
| Specification review · loop | 54.88 ms | 118.67 ms |
| Specification review · setup | 3.14 ms | 275.17 ms |
| Specification review · total wall time | 113.75 ms | 523.96 ms |
| Specification review · peak Python RSS | 29.03 MiB | 90.58 MiB |
| Extra graph checkpoint disk space per full run | 0 | 508 KiB |

The main loop difference was about 31 ms over 28 days. The observed ranges overlap. Five runs provide a small local sample. Setup includes constructing the runtime and importing the graph modules on demand. Total wall time also includes launching a Python process, exporting results, verifying the order and checking assertions. Peak RSS covers the Python worker only. Both paths already use SQLite for the business records. Longer-lived workers could amortize setup, and synchronous graph checkpoints deliberately favor durability.

| Outcome per complete replay | Software change | Specification review |
|---|---:|---:|
| Confirmed bookings | 10 | 1 |
| Sandbox messages | 64 | 5 |
| Orders | 1 | 1 |
| Specialist proposals | 33 | 6 |
| Unique recorded requests | 30 | 6 |
| Tokens in original request logs | 6,869 | 1,117 |
| New inference requests | 0 | 0 |

The benchmark uses [recorded answers](traces/change-2/calls.json) and fails on unknown prompts. Model cost and network latency are outside this comparison. Software builds produce new commit IDs. We require a release ID and compare the order, event and notice counts, plus all business receipts. The release ID itself can differ. The current day 8 path supersedes the stale request before dispatch, so the exact sequence of log messages can differ from the older archive.

## Reliability and effort

- **Price change.** The day 7 snapshot contains €480. Day 8 requests approval for €520. The affected buyer receives exactly one quote at €520. A separate test changes the terms while waiting and requires both runners to reject the old resume identity.
- **Approval.** Each runner suspends with no new receipt, exits, reopens, rejects the wrong identity and completes the same order after a valid resume. Additional checks cover a stop switch, missing review context and repeated resume.
- **Recovery.** Each runner lost a disposable process at six boundaries covering initial outreach, quotation, calendar booking, before Factory submission, after Factory acceptance and the customer update. All 12 recovered to the expected receipts and one order. The shared outbox and service lookups provide that protection. The graph alone cannot make a remote effect atomic.
- **Complexity.** The comparison adds a 44-line custom adapter including a shared review helper and a 99-line graph adapter. Those counts exclude the common sales implementation. The optional environment contains 41 pinned packages. The graph adds a second persistence boundary, so a future production migration needs failure tests between the business commit and graph checkpoint.
- **Limitations.** These are deterministic fixture replays. The policy checks cover the tested events and authorized effects. They cannot certify safety on new inputs. The approval test uses an owner script, and the two external service paths are sandboxed. No Swan endpoint, graded run or submission was changed.

Reconsider LangGraph if branching, long waits or orchestration recovery become expensive to maintain. A useful next comparison would exercise multiple independent approvals per customer and concurrent owner changes against the same service contract.

## Reproduce

Run from the Week 3 directory after the sibling Week 2 harness has been built as described in [README](README.md). Put the environment outside the project. Dependency installation requires network access. The test and benchmark run offline.

```sh
python3 -m venv ../veriflow-graph-env
../veriflow-graph-env/bin/python -m pip install -r journey/orchestration/requirements.txt
../veriflow-graph-env/bin/python journey/test_orchestration.py
../veriflow-graph-env/bin/python journey/compare_orchestration.py --repeats 5
```

The benchmark refreshes evals/orchestration.json only after all checks pass. It terminates only the disposable child workers created for the six crash tests. The tables above describe the initial measurement.

## Concurrent work and crash recovery

The timing table above predates the concurrency changes. The follow-up checks correctness using independent worker connections in a shared temporary workspace. Each worker owns its own Runtime. The [contention tests](journey/test_concurrency.py) use fixed offline responses. The [daily scheduler test](journey/test_orchestration.py) uses archived model calls for both coordinators.

| Situation | Observed before the fix | Control and verified outcome |
|---|---|---|
| Three buyers each send the same reply twice while the owner reprices and a fourth buyer withdraws | Two workers could insert the same event ID and one raised a SQLite uniqueness error | The runtime takes a write transaction before reading event identity and policy. After the burst settles and the owner approves, three €520 quotes go out. The queued €480 quote stays blocked. |
| Eight dispatchers see one queued quote | More than one worker could process the same job | One dispatcher owns the workspace until it finishes. The test requires one dispatch, one receipt and one completion. |
| A withdrawal commits after authorization and before receipt insertion | The acknowledgement restored an earlier copy of consent | Receipt handling reloads the account inside the write transaction. The in-flight send is recorded and consent stays withdrawn. |
| An old worker delivers a day 2 event after day 3 | Its cached clock allowed the ledger to move backward | The worker reloads the committed day and rejects the late event. |
| Three schedulers attempt day 2 | Additional test for both runners | The scheduler locks the workspace before checking the previous day. One worker commits, two reject stale work, and a reopened runner completes day 3. |

A simulated payment notification in the burst is rejected and rolled back. No payment provider, settlement ledger or refund workflow is implemented. The cancellation is an explicit contact withdrawal. It does not reverse a completed order.

The four runtime tests passed across 50 repetitions. Run them once with `python3 journey/test_concurrency.py`. In the optional environment run `python journey/test_orchestration.py` for both schedulers. The [post-change replay](evals/contention-recovery.json) covers both products, approval restart and six crash points per runner.

The two SQLite lock files isolate scheduling and dispatch from ordinary event writes. The operating system releases locks on process exit. Contention can still cause timeouts and requires callers to retry with stable IDs. The test covers local SQLite workers, with dispatch following the event burst and one targeted in-flight interruption. It does not establish distributed execution, cancellation of an already dispatched message, or throughput with live model calls.

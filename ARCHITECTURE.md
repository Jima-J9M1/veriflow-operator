# VeriFlow operator architecture

The owner wants six confirmed, qualified bookings in 28 simulated days. [Sales](journey/sales.py) is the single-writer entry point. The same runtime takes a product ID for a second, narrower exercise.

```mermaid
flowchart LR
  M[Private market] -->|public cards and scoped replies| L[Lead and daily planner]
  O[Owner script] -->|terms, approvals, pause| L
  L <--> D[(SQLite facts, tasks, events)]
  L <--> B[(Weekly outcome counts)]
  L --> C[Context recipe]
  C --> A[Discovery / Research / Outreach / Conversation / Delivery]
  A -->|validated proposal| L
  L --> P[Current policy and authority]
  P --> Q[(Outbox)]
  Q --> G[Dispatch recheck]
  G --> S[Mail and calendar]
  G --> F[Factory v1 or review queue]
  F -->|order status| D
  S -->|receipt| D
  D --> R[Owner report and audit]
```

## Where decisions belong

One deterministic lead ranks current obligations, asks for missing information, requests approvals and reacts to confirmed outcomes. An additional model vote cannot grant consent or change the owner's price. A single writer serializes those decisions and saves the selected queue before acting.

| Specialist | Typed proposal | Why isolate it |
|---|---|---|
| Discovery | interpret_disclosure | Read an objection without seeing private profiles or approval state |
| Research | assess_fit | Check the prepared pilot's need and acceptance independently of a buyer's price request |
| Outreach | select_template | Decide whether a promised return is due without sharing negotiation history |
| Conversation | interpret_reply | Interpret meeting language separately from the trusted calendar record |
| Delivery | review_scope | Check two decisions and current scope without a mailbox or submission capability |

[Measured context comparison](evals/integrated.json) re-encodes the same decisions with prior buyer replies attached. The specialist inputs totaled 4,476 bytes versus 10,806 bytes with the thread attached. This measures the field selection only. It does not compare sales accuracy against a generalist model. Calls can add latency. In [trial one](traces/change-1/run.json), the lead treated a request to clarify as a terminal handoff. In [trial two](traces/change-2/run.json) the lead asked for examples, returned the answer to research and obtained a fit recommendation.

## Persistence and control

An event fingerprint rejects conflicting duplicates. The operator records intent before the worker sends. It rechecks consent, role, current terms, owner decisions, quiet periods and the pause switch. Mail and calendar use a separate receipt database. Delivery uses a stable scoped order ID. A worker recovering an uncertain result checks status first. A confirmed absence permits the same identity to retry. [Recovery tests](JOURNEY.md) include a killed worker and a simulated lookup timeout.

The tiers are act within policy, notify after a confirmed booking, wait for approval, and never. The [owner contract](AUTONOMY.md) identifies the boundaries. No model holds service credentials or dispatch tools.

## Extending the system

Edit the [owner](market/owner.json), [products](market/products.json) or [agent recipes](journey/agents.json), validate with `python3 journey/registry.py`, then run the suite. The [schemas](schemas/) constrain fields and tool and channel names. Approved templates, supported protocol implementations and the simulated market adapter live in code. A new specialist can reuse an existing proposal interface and compatible route. A new kind of effect needs a handler. The [review product](traces/review-1/run.json) selects a second local adapter. Its checklist is deliberately smaller than a software build.

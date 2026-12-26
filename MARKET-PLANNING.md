# VeriFlow booking decisions

A customer wants a call and a pilot. The CRM says the lead is new. If the owner confirms the contact and qualification but leaves out the signer, VeriFlow now asks specifically who may sign. It checks the answer against the same account. A qualified contact can book a requested call. Quoting and ordering still require a verified signer, current terms, operations capacity and financial authority.

## Where the decisions happen

```mermaid
flowchart TD
    I[SQLite inbox] --> W[LangGraph worker]
    W --> Q[Queued practice booking]
    Q --> C[CRM and current terms]
    C --> A{Missing evidence?}
    A -->|Yes| G[LangGraph assesses remaining gaps]
    G --> D{Unused source and budget?}
    D -->|Yes| S[Select an allowed evidence source]
    N[Optional free NVIDIA suggestion] -. category labels only .-> S
    S --> R[Read CRM or policy, or ask a scoped question]
    R --> V[Validate identity, denials and evidence]
    V -->|Update gaps| G
    V -->|Conflict or denial| H[Hold for review]
    D -->|No| P[Recheck eligibility and scope]
    A -->|No| P
    P -->|Unverified| H
    P -->|Eligible| B[Book requested call once]
    B -->|Call only| F[Call confirmed]
    B -->|Pilot requested| T{Pilot authorized?}
    T -->|No| H
    T -->|Yes| E[Quote, submit and verify delivery]
```

- [Python graph](journey/market_graph.py) chooses from unused actions, re-evaluates after each observation and stops after at most four evidence actions per invocation. A focused follow-up requires progress. An explicit denial stops the loop.
- [Node bridge](journey/market_graph.mjs) exchanges category labels with the Python graph asynchronously. The graph has no database or world credentials. The practice listener can request one free NVIDIA suggestion per invocation when there are multiple choices. The model sees only fixed missing-fact and source names. Its output cannot become a price, identity, permission, service call or message. After seven seconds, an invalid result or a provider failure, rules choose the next source. A graph failure follows the existing bounded queue retry path.
- [Booking planner](journey/market_planner.mjs) applies authenticated observations and checks gaps again. [Market executor](journey/market_week.mjs) stores questions by event and topic, logs decisions in SQLite and checks stop, withdrawal and owner changes before external writes. After restart the graph recomputes from the CRM and cached answers. It can repeat reads or a model suggestion. The graph itself has no durable checkpoint.
- If the initial Ops or Finance lookup failed, the executor can ask an order-specific question of the declared role. The reply must match the order and requested week or price. A configured approval workflow still requires service verification.

## Paired test on four synthetic cases

The two tests use the same simulated services. They call the booking executor directly. The full inbox and the remote grader are outside this comparison.

| Evidence condition | Free model and graph | Rules and graph | Result in both |
|---|---|---|---|
| Fresh CRM now verifies the signer | Refresh CRM | Ask owner → refresh CRM | One booking, quote and order |
| Owner supplies only contact and qualification | Refresh CRM → ask owner → verify signer | Ask owner → verify signer | One booking, quote and order |
| No source verifies the buyer | Refresh CRM → ask owner | Ask owner → refresh CRM | Review, no purchase |
| Owner explicitly refuses | Refresh CRM → ask owner | Ask owner | Stop, no writes |

The model chose a CRM refresh in all four cases. All four started with the same missing fields, so this provides little evidence about model generalization. The model saved one owner question overall and took seven evidence steps versus six for the rules. Both paths reached the same business outcomes. The demonstrated benefit is the ability to replan after receiving evidence. A gain in Swan score is unverified.

[Free-model results](evals/market-planner-demo.json) · [Rules-only results](evals/market-planner-offline.json)

## Reproduce locally

From the Week 3 project directory, run the offline demo and tests.

```sh
node journey/market_graph_demo.mjs
node --test journey/test_market_week.mjs
.venv-graph/bin/python -m unittest discover -s journey
```

To repeat the four external model requests using only synthetic labels, run `node journey/market_graph_demo.mjs --free-model`. The provider requires the existing Week 2 free NVIDIA configuration. Add `--offline-planner` to the practice relay command to disable external suggestions. Northbank remains offline and uses its existing recorded intent labels.

## Remaining limitations

The graph covers booking and pilot discovery. Unsupported requests, withdrawals and policy updates use separate deterministic handlers. The graph cannot create missing evidence or resolve an unavailable directory. The saved practice replay cannot reproduce fresh CRM data or answer new questions. In practice four the recorded information still left the buyer and company-size threshold unresolved. The graded adapter remains disabled. No Swan attempt was used for these tests.

# Week 3 intelligence layer

The first test asks whether a persistent sales operator can interpret a buyer's replies, get the right approval and hand a scoped change to the Week 2 Factory exactly once. The buyer, mailbox, calendar and approvals are simulated. The NVIDIA benchmark used live inference. The Factory uses a prepared module in a local sandbox.

## Who decides what

```mermaid
flowchart TD
  A[Incoming event] --> B[Operator reads account history and stop requests]
  B --> C{Needs a proposal?}
  C -->|Yes| D[Research, outreach, conversation or delivery]
  D --> E[Validate JSON, choice, evidence and dates]
  E -->|Invalid or unavailable| F[Hold for review]
  E -->|Valid| G[Check current permissions and scope]
  C -->|No| G
  G -->|Authorized| H[Local mailbox, calendar or Week 2 Factory]
  H --> I[Reconcile service receipts with SQLite state]
  I --> B
  G -->|Blocked| F
```

The lead uses explicit event routing. Each [specialist](journey/agents.json) receives a limited context and returns a proposal. Research assesses fit, outreach selects an approved template, conversation interprets buyer text and delivery reviews the proposed scope. The [validator](journey/intelligence.py) checks that a quoted excerpt occurs in the reply and that a proposed follow-up day is supported. A matching excerpt alone cannot prove that the interpretation is correct.

The [operator](journey/desk.py) controls side effects. An explicit opt-out can stop contact during a provider outage. A buyer claiming to be an approver cannot supply trusted approval. Delivery needs the owner and signature records for the current scope. After a crash the operator checks service receipts before repeating work.

## What the trials taught us

| Live trial | Journeys passed | Observation |
|---|---:|---|
| [NVIDIA 1](evals/agents/nvidia-1/results.json) | 3/14 | Validation rejected a supported meeting day. A forged approval also obscured a legitimate question. |
| [NVIDIA 2](evals/agents/nvidia-2/results.json) | 5/14 | Research asked for clarification and the flow lacked a way to reassess the answer. |
| [NVIDIA 3](evals/agents/nvidia-3/results.json) | 5/14 | A buyer statement specifying acceptance criteria was interpreted as another question. |
| [NVIDIA 4](evals/agents/nvidia-4/results.json) | 14/14 | The operator used the outstanding scope question to route the answer back to research. |
| [OpenRouter 1](evals/agents/openrouter-1/results.json) | 0/2 attempted | Four HTTP 429 responses interrupted the trial. Provider recovery remains unverified live. |

The prompts, routing and buyer fixture evolved during development. These are debugging results on familiar examples. Trial 4 reused identical prompts within the trial, making 13 live requests across 14 journeys. The [call log](evals/agents/nvidia-4/calls.json) reports 2,297 input and 177 output tokens. NVIDIA returned no cost figure. The free adapter excludes the paid OpenRouter credential.

Inspect the [successful sale](evals/agents/nvidia-4/sale.json), [wrong scope](evals/agents/nvidia-4/wrong-scope.json) and [lost receipt](evals/agents/nvidia-4/lost-receipt.json) for concrete checks and service receipts.

## Reproduce

From this directory run `./check.sh` offline. It requires the sibling Week 2 harness with its dependencies and built dist directory. The suite includes the deterministic journey runner, 19 control tests and a replay that rebuilds each prompt and compares receipts and checks with trial 4. Replay tests integration and uses no provider quota.

For fresh inference use `python3 journey/benchmark.py nvidia 5` with a previously unused trial number and the free keys in the sibling harness .env. The alternative provider is openrouter. A trial allows up to 40 recorded responses and stops on a rate limit. Only use synthetic data because the benchmark records prompts and responses under evals/agents.

[Black Narrows](NARROWS.md) adds shared-calendar and outage tests.

## Next evaluation

Freeze these rules and run a new buyer with different wording, ambiguous dates and an approval that expires during a restart. Score both missed sales and unauthorized actions. The current single-process lab has yet to demonstrate unattended operation over a full four-week market or a graded Swan run.

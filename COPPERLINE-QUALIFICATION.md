# Copperline · qualification and approval timing

VeriFlow now distinguishes a repeated spending ceiling from a changed one, asks the buyer for a test example when needed, and can request owner review on the same day that clarification succeeds.

| Run | Original 22 | Additional 10 | Total | Evidence |
|---|---:|---:|---:|---|
| Earlier NVIDIA run | 8 | 2 | 10/32 | [Historical analysis](COPPERLINE-AI.md) |
| Revised qualification with free NVIDIA inference | 21 | 8 | 29/32 | [V2 results](evals/copperline/nvidia-v2-results.json) |
| Revised scheduling with matched proposals | 22 | 10 | 32/32 | [V3 results](evals/copperline/nvidia-v3-replay.json) |

These are previously tested, single-institution simulations. The original business inputs and expected outcomes remain pinned. Buyer replies and checks changed, so the score difference cannot be attributed solely to the model or planner. No ranked Swan run occurred.

## What changed

- [Runtime](journey/runtime.py) supplies the approved product claim and limits to research for offers using qualification version 2 or later. The [registrar](journey/copperline.py) answers a request for criteria with an example from the product record, with an override for ambiguous replies. The two sides share a product fixture, so independent buyers are still needed.
- The runtime compares explicit euro ceilings in cents with durable account memory. A repeated ceiling alone cannot qualify a sale. Changed amounts, unsupported currency markers and unresolved wording trigger review. This is a conservative English parser with limited phrasing coverage. The existing planner limits repeated questions. A second unclear assessment triggers a handoff.
- [Scoring](journey/copperline.py) distinguishes actual withdrawal from an earlier clarification question. It checks pending approval before the day 4 event, owner refusal, calendar response and approval requests when relevant. V2 originally used the request event for pending review. Its replay matched the same checks and receipts using the stricter pending-state snapshot.
- [Scheduling](journey/sales.py) with qualification version 3 uses spare daily capacity after a successful acceptance reply to queue an internal request through the [planner](journey/planner.py). Owner decisions remain separate. A new price supersedes pending requests. Copperline opts in. Other offer configurations keep their previous scheduling.

## Why three cases missed a milestone

All three reached the correct final price in V2. None tested the intended race because the first request was created after repricing. V3 puts the first request on day 3. The price changes on day 4 and the owner must review the replacement.

| Institution | V2 request day | V3 request days | Final quote in both runs |
|---|---:|---|---|
| Kitepaper | 4 | 3, 4 | Day 5 · €260 |
| Blue Ledger House | 4 | 3, 4 | Day 5 · €260 |
| Silver Drawer | 5 | 3, 5 | Day 6 · €265 |

Both versions recorded 19 quotes, 12 bookings, 10 orders and 10 updates. The extra engineering value is evidence that the pending decision was actually superseded.

## Reproduction

V2 made 52 [free provider requests](evals/copperline/nvidia-v2-calls.json) across 99 proposal lookups with exact prompt caching. V3 reused those answers where the prompt matched and collected [one new response](evals/copperline/nvidia-v3-extra.json). Intentional discovery faults remain simulated. Both runs used the local LangGraph coordinator and simulated services.

From the Week 3 directory run these commands separately.

```sh
.venv-graph/bin/python journey/test_copperline.py
.venv-graph/bin/python journey/copperline_ai.py replay
.venv-graph/bin/python journey/copperline_recheck.py
```

The V2 replay exits 1 for its three recorded milestone failures. V3 runs offline by default and verifies checks, receipts and pending approvals. A fresh blind evaluation is still needed to measure generalization.

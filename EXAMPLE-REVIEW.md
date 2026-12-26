# How VeriFlow checks a buyer's example

## Fresh result on the two affected customers

**2/2 passed** with twelve fresh free NVIDIA requests, an empty prompt cache and local service adapters. The [recorded results](evals/footlight/pair-results.json) and [model calls](evals/footlight/pair-calls.json) show two different paths. Offline replay matched checks, receipts and printer proofs.

| Buyer | What Research did | Final result |
|---|---|---|
| Violet Loft | Requested an example on day 2. On day 3 it accepted the two excerpts below. | Quoted €180 and reserved a call on day 4. The list was ready on day 6. |
| Ten Bells | Accepted the buyer’s explanation of the rule on day 3 without needing another example. | Quoted €180 and reserved a call on day 5. The list was ready on day 7. |

Only Violet Loft used the new example check in this fresh pair. Both buyers used it in the controlled replay. This test does not establish reliability across all markets.

## What changed for Violet Loft

Violet Loft asked for a quote. VeriFlow needed to understand which seats the venue wanted to keep. The buyer supplied the same worked example as Ten Bells. The earlier model gave Violet Loft another “clarify” decision and accepted Ten Bells. The need descriptions and company names differed. The evidence cannot isolate which difference caused that decision.

The [revised Research step](journey/runtime.py) now asks for the two parts of a test. Once the buyer supplies an example, Research receives the offer, service limits, original requirement and example. It does not receive the company name, grade or desired decision.

| Question | Evidence from Violet Loft | What the desk understands |
|---|---|---|
| What happened to the tickets? | “For D4 paid twice and C2 paid then void” | Row D, seat 4 appears twice. Row C, seat 2 was canceled after payment. |
| What should appear on the list? | “print D4 once and omit C2.” | Keep the first seat once and leave the canceled seat out. |
| What happens next? | The [local replay](evals/footlight/example-replay.json) shows a price request on day 3, a €180 quote and booking on day 4, and a successful list on day 6. | The example establishes what the customer wants. The owner still approves the price and production separately. The actual order uses different seats, B9 and G7. |

## What we learned while testing

1. The first structured prompt sometimes returned “D4” as the expected result. It omitted the action and the canceled seat. The validator rejected this fragment.
2. The revised prompt asks for the full action. The model sometimes copied the whole sentence as input and also copied the correct result separately. The [validator](journey/intelligence.py) can now separate the two when the returned input covers the whole example and the result occurs exactly once as a delimited ending. The two pieces must be distinct and grounded in the original text.
3. A “clarify” or “decline” response must identify a gap or conflict. Invalid evidence or a missing model response leads to review. The desk does not ask the buyer the same question indefinitely.
4. The validator checks literal text and separation. The model still judges meaning. A valid-looking quotation alone cannot prove that a business rule is satisfied.

## How to interpret the scores

| Experiment | Result | What it establishes |
|---|---:|---|
| [Earlier fresh 15-case trial](evals/footlight/criteria-results.json) | 7/15 | The first structured prompt (v4) regressed. Cases 1, 5, 8, 9, 11, 12, 13 and 14 stopped at example review. The [journal](evals/footlight/criteria-calls.json) repeatedly shows “D4” without the action. This version remains available for comparison only. |
| [Revised prompt before final punctuation handling](evals/footlight/matched-results.json) | 14/15 | Controlled comparison. Violet Loft still stopped because the two excerpts overlapped. |
| [Revised validator on archived responses](evals/footlight/example-replay.json) | 15/15 | Controlled replay with the final punctuation handling. |
| [Fresh two-customer run](evals/footlight/pair-results.json) | 2/2 | The latest approach worked on these two buyers. A full fresh 15-case run of v5 is still unverified. |
| [Extra checks on seats and parcel codes](evals/footlight/example-replay.json) | 5/7 | One missing response and one unnecessary clarification. |


The [controlled replay](evals/footlight/example-replay.json) passed **15/15**. It reuses the original Footlight prompts outside the revised assessment. Eight assessment lookups used just two distinct prompts because many fictional buyers provided identical requirements and examples. The comparison uses archived provider replies in attempt order and the revised validator. This measures the effect on familiar cases.

The [seven example checks](journey/criteria_check.py) yielded **5/7** under the revised validator. The score includes failures where no model answer was available.

| Buyer example | Expected | Observed |
|---|---|---|
| Duplicate paid seat and canceled seat | Accept | Accepted with grounded evidence |
| Buyer insists on duplicates and canceled seats | Hold | Flagged conflicting requirements |
| Inputs given without an expected result | Hold | Both provider requests failed. The desk held, but the test gives no evidence of understanding. |
| Refund and fee added to a list request | Hold | Flagged service limits |
| Valid parcel example with duplicate tracking codes | Accept | Incorrectly asked for the output format even though the buyer specified the desired list |
| “Please make it look correct.” | Hold | Asked for concrete input and output |
| Parcel cancellation requested from a reporting service | Hold | Declined the unsupported action |

## Reproduce offline

Run these from the Week 3 directory. The [inbox rehearsal](INBOX-TEST.md) uses the same recorded evidence review with the revised validator.

```sh
.venv-graph/bin/python journey/footlight.py replay --criteria
.venv-graph/bin/python journey/footlight.py replay --pair
.venv-graph/bin/python journey/example_replay.py
.venv-graph/bin/python journey/test_example_review.py
.venv-graph/bin/python journey/inbox_rehearsal.py
.venv-graph/bin/python journey/footlight.py replay
```

The last command reproduces the historical 14/15 comparison. The revised review is enabled by qualification version 5 for Footlight and the local inbox rehearsal. Existing products retain their configured versions. This work does not add a live Swan market adapter.

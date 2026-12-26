# The 28-day sales planner

The local goal is six qualified bookings. The simulation counts one confirmed calendar receipt per distinct company after a buyer discloses an eligible need, an authorized signer accepts and the budget covers the approved quote. Attendance and revenue are outside this test. The official qualification rule still needs owner confirmation.

## One working day

1. The market delivers owner changes, including the day 8 price replacement, day 17 pause and day 18 restart. Approval responses arrive separately from approval requests.
2. The [planner](journey/planner.py) reads public cards, account disclosures and confirmed bookings. It persists the ordered queue, decisions, capacity and remaining gap in SQLite.
3. Stale quotes take priority over due promises, new quote approvals and new introductions. Older opportunities come first within a group. Uncontacted leads use a stable ID tie-breaker. No new leads are approached after the goal. Existing promises continue.
4. Capacity is two planned tasks per day. Falling behind a straight-line target increases it to four. An owner pause lowers it to zero. Inbound replies and service operations do not consume planned task slots.
5. The operator rechecks permissions and dispatches through the local outbox. Each weekly restart after days 7, 14 and 21 reloads the saved plan before execution. The runner submits every plan twice to exercise deduplication.
6. The [simulator](journey/campaign.py) responds to service receipts. The operator uses a model to interpret quotes and meetings and select follow-ups in live mode. The simulator provides structured referrals and fit, budget and timing disclosures. The lead's ranking is deterministic.

## Limits of the evidence

This simulation reuses 30 fictional organizations. The owner preapproves a discovery template and responds to current-price requests the following day. Eligible buyers accept affordable current-price offers. Discount-sensitive buyers in the standard variant accept current terms, while the slow variant sends them to review. Unsupported and other unresolved objections go to review. These are simplified buyer behaviors. The experiment does not test independent discovery of every objection, response to real prospects, or a deployed continuous worker.

The saved daily priorities and account state survive worker restarts. The market simulator itself remains in the same Python process. Local tests use a temporary database and export traces before cleanup. A production scheduler would need an external clock, durable market delivery and reconciliation across service outages.

## Results

| Trial with free NVIDIA inference | Week 1 | Week 2 | Week 3 | Week 4 |
|---|---:|---:|---:|---:|
| [Initial standard](evals/campaign/nvidia-1/normal.json) | 3 | 5 | 7 | 10 |
| [Initial slow](evals/campaign/nvidia-1/slow.json) | 3 | 5 | 5 | 5 |
| [Revised standard](evals/campaign/nvidia-2/normal.json) | 3 | 5 | 7 | 10 |
| [Revised slow](evals/campaign/nvidia-2/slow.json) | 3 | 5 | 5 | 8 |

Each trial ran the standard campaign first. The two campaigns shared a 40-request ceiling and a cache of identical prompts. The initial trial used all 40 requests including 10 retries. Three remaining meeting proposals went to review. After moving date guidance into the initial conversation prompt, the [second trial](evals/campaign/nvidia-2/calls.json) used 33 requests and 9,381 reported tokens with no retries. The log stores the appended system instruction in retry_hint even when it was present on the first attempt. NVIDIA did not report monetary cost. Two runs cannot establish how often the model will repeat these results.

[Controlled offline comparison](evals/campaign/comparison.json) used the same structured inputs with two daily tasks versus two rising to four when behind. The standard market reached six bookings on day 18 with fixed capacity and day 15 with adaptive capacity. In the slow market both reached six on day 24. Three buyers had asked for quiet until day 22. The planner resumed two on day 22 and the third on day 23.

## Reproduce from the Week 3 directory

- Run `./check.sh` offline for the regression suite, deterministic markets, receipt replay of the second trial and the capacity comparison.
- Run `python3 journey/campaign.py replay 1` to reproduce the original slow-market failure. Its nonzero exit is expected.
- Run `python3 journey/campaign.py live 3` for a fresh trial using a new number, the sibling Week 2 build and configured free NVIDIA keys. Only use synthetic data. Prompts and proposals are saved.

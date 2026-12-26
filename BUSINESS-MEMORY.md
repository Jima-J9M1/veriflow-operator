# Business memory and weekly improvement

The [learning planner](journey/business_memory.py) chooses between two owner-approved scope questions. One asks explicitly for blockers, the other is shorter and makes budget and timing optional. This choice cannot authorize a discount, sign a contract or override a withdrawal. To preserve the original comparisons, the earlier campaign runners retain their fixed openings.

## What crossed the campaign boundary

Each simulated week uses eight new organizations, four with fewer than 25 employees and four larger ones. Every week starts with a fresh local service database. A separate SQLite store carries forward counts by company size, approved question and outcome. The outcome categories are booked, withdrawn, price, objection, review and unresolved. A sent question needs a service receipt to enter the denominator. A booking needs a calendar receipt. The store rejects other outcome fields and duplicate commits with changed counts.

Memory is scoped to the owner, product, terms and approved question set. A change to any of them invalidates reuse of the prior plan. This grouping is a simulation assumption. Each weekly export has counts, a forecast, a decision and a source reference. Detailed synthetic messages and provider logs stay in the evaluation directory. Small aggregate groups still pose privacy risks if used with real data.

## How the planner changes

1. In weeks one and two, randomly assign equal numbers within each group to both questions using a fixed seed. Compare bookings and withdrawals. Select no new language.
2. Estimate the booking rate as (bookings + 1) / (attempts + 2) over at most four previous weeks. Require four observations per opening within the group, a 15 percentage point advantage and no increase in withdrawal rate.
3. In the staged version, try the selected alternative with two buyers. Check their replies before expanding. A withdrawal, unresolved review or two days without both replies sends the remaining buyers back to the original opening. A withdrawn buyer remains suppressed.
4. At the next week boundary, revert if the alternative missed its forecast by over 30 percentage points with at least four observations or withdrawals exceeded 25% with at least two observations. Keep the rollback in place until a new comparison has at least four observations per opening. The thresholds are engineering choices for a small synthetic test.

## What the two trials showed

| Confirmed bookings | Week 3 | Week 4 | Combined | Withdrawals |
|---|---:|---:|---:|---:|
| Fixed opening | 2 | 6 | 8 | 4 |
| Learned opening across the group | 6 | 2 | 8 | 4 |
| Two-buyer rollout | 6 | 4 | 10 | 2 |

The [initial trial](evals/learning/1/summary.json) was a tie. The [staged retest](evals/learning/rollout-1/summary.json) reused only the first two training summaries, then reran both comparison weeks with fresh inference and separate service databases. The comparison arms within a trial shared cached responses to identical prompts. The two free NVIDIA trials recorded 31 and 20 requests respectively, with 8,355 and 5,591 reported tokens. No monetary cost was returned.

The [simulator](journey/learning.py) explicitly makes the smaller buyers prefer shorter wording, then reverses that preference in week four. Two larger buyers in each cohort have a low budget or a mandatory guarantee. No person took part. The trial exercises adaptation under a known change, with no basis for predicting an improvement in real sales. The staged approach still missed two bookings relative to the fixed opening in week four. The next-week rollback was verified offline. No fifth week was run.

## Inspect or reproduce

- [Week 1](memory/learning-1/week-1.json) · [Week 2](memory/learning-1/week-2.json) · [Week 3](memory/learning-1/week-3.json) · [Week 4](memory/learning-1/week-4.json) · [Next plan](memory/learning-1/next-plan.json)
- Run `./check.sh` in the Week 3 directory to replay the saved trials, run memory tests and rebuild the aggregate snapshots. SQLite files are temporary in the lab. The saved JSON records allow reconstruction after process exit.
- For a new live experiment use `python3 journey/learning.py live 2`. To independently retest the staged approach against the archived first trial's training weeks use `python3 journey/rollout.py live 2`. Use unused trial numbers, the built Week 2 harness and free NVIDIA keys. Only synthetic inputs are appropriate for the logging configuration.

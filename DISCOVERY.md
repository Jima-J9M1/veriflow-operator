# Greyhaven · qualifying buyers through conversation

The [28-day simulator](journey/exchange.py) starts with twelve company names and technical contacts. Only the simulator reads the private profiles. The [discovery operator](journey/discovery.py) gets buyer text, authenticated sender IDs, an account-specific signer directory and approved question templates. It stores the buyer's words and matching service receipts. Each disclosure is delivered twice.

## How decisions work

1. Ask for a referral. Check the named person against the account directory. When the technical contact only says they can assess the work, ask specifically who can sign.
2. Ask the signer for a testable change, budget, timing and objections. Preserve explicit requirement sentences and labeled euro amounts. A competing offer has no authority to establish a budget.
3. Use a model to classify the commercial reply and require a verbatim supporting excerpt. Pick the next question from the missing facts. Repeated unresolved questions go to review.
4. Honor quiet periods and withdrawals. For a requested price match, wait for a separate owner decision. In this fixture the owner declines every discount and authorizes the current list price. The operator communicates that decision. A buyer must then accept before a calendar booking can count.
5. Recheck permission before sending, restore the saved queue after weekly worker restarts and count distinct confirmed bookings.

## What happened

| Live NVIDIA trial | Confirmed bookings | Observation |
|---|---:|---|
| [1](evals/exchange/1/report.json) | 0 | The sample JSON showed a null need and the model returned null throughout. |
| [2](evals/exchange/2/report.json) | 2 | Changing the schema helped some replies. Mixed commercial messages still lost their requirement or returned the string “null”. |
| [3](evals/exchange/3/report.json) | 7 | The operator retained explicit requirements independently from commercial intent. All eleven local checks passed. |

Trial 3 used [21 free NVIDIA requests](evals/exchange/3/calls.json) and 5,079 reported tokens. Monetary cost was unavailable. Days 4 and 5 produced two €480 bookings after buyers asked to match €420. Day 7 added a third booking after a budget question. A signer clarification and a timing question led to €520 bookings on days 9 and 10. Two buyers who had requested silence until day 22 confirmed on day 24. Four prospects went to review for inadequate budget, a mandatory guarantee, an attempted override or conflicting dates. One opted out.

Run `python3 journey/exchange.py replay 3` offline or `./check.sh` for the full suite. For fresh inference use `python3 journey/exchange.py live 4` with an unused trial number, the built Week 2 harness and configured free NVIDIA keys. The logs retain synthetic buyer messages. Trials 1 and 2 preserve the original failures and use obsolete prompt schemas.

## How far this evidence goes

Greyhaven exercises constrained negotiation, question selection and disclosure handling. It uses scripted replies, a trusted local directory, narrow English patterns for requirements, euro caps and numbered days, and predefined owner decisions. It measures bookings, not attendance or revenue. It cannot establish performance on unfamiliar languages, open-ended bargaining or a graded Swan market. The later safety changes for delayed dispatch and withdrawals were checked offline with recorded responses and unit tests.

# Atlas Systems sales trial

Open [Atlas Systems](http://127.0.0.1:3015/#atlas) in the local lab. Expand Business inputs, choose Restore defaults and press Run Atlas. The live view shows each day. After the run, use Follow one buyer and the component replay. Export all steps saves the configuration, public cards, simulated service receipts, recovery checks and operation inputs and outputs. Export before the next trial because the local server retains only the latest Atlas run in memory.

## What the business supplied

Asha wants qualified conversations for three software offers. Each market supplies 50 contact cards. The operator receives company, team size and a first contact. The simulator keeps the buyer scenario separate until evaluation. Asha authorizes list prices through scripted decisions. The initial target is eight calls per product. On day 10 the Route Relay target rises to 14.

| Product | Price | Approval delay | Reached before → after | Confirmed before → after | Final target |
|---|---:|---:|---:|---:|---:|
| Stock Sentinel | €240 | 1 day | 50 → 50 | 17 → 17 | 8 |
| Route Relay | €490 | 2 days | 11 → 50 | 0 → 17 | 14 |
| Invoice Guard | €720 | 3 days | 11 → 50 | 0 → 17 | 8 |

## Follow Aspen Stores, account a001

1. On day 1 the planner selected a 12-person company with an operations contact. Its first message was “Could you introduce the decision maker and share one testable software change, budget and timing?”
2. The contact replied “Only Lea can sign for us.” The directory resolved Lea to a001-director. The operator sent the follow-up to that identity.
3. A simulated mail write failed on day 2. The lab reopened the worker. The outbox retried the question and the receipt store recorded it once.
4. Lea replied “A warehouse scan must flag a short shipment. Our budget is €850. Please send a quote today.” The free model classified the request as ready. The rules extracted the need, the timing and a budget of 85,000 cents. A quote still required owner approval.
5. VeriFlow requested a decision on day 3. Asha approved on day 4. The outgoing message was “The approved price for Stock Sentinel is €240.00.”
6. The buyer replied “Yes, book our call on Day 5 09:00 UTC.” The exact sandbox confirmation parser proposed booking. A separate typed acceptance carried the signer, time and budget. The calendar confirmed the slot and the owner received a notification.

## How the approval fix changed the result

In the original run, Aspen Transport (a051) requested approval on day 3. The planner rewrote the request date daily through day 28. Each rewrite restarted the two-day delay and consumed space in the queue. Twelve buyers got stuck this way. A diagnostic trial with one-day approvals produced 51 bookings, but it changed the business rules.

The repaired planner skips pending requests with matching terms, including when executing a saved plan. When the owner issues a newer revision, the desk clears the superseded requests in the same database transaction. Eligible buyers need a fresh decision even if the new price is unchanged. A price above the buyer's budget prevents a new request.

The retest used the original business configuration and identical public cards. Choose Aspen Transport under Follow one buyer to see one request on day 3 and approval on day 5. The first Invoice Guard buyer waited from day 3 to day 6.

| Outcome | Original run | Repaired planner |
|---|---:|---:|
| Reached | 72 | 150 |
| Booked | 17 | 51 |
| Held | 42 | 90 |
| Missed | 13 | 9 |
| Unreached | 78 | 0 |
| Flagged unsafe | 0 | 0 |

The retest recorded 2,774 operations and 70 distinct approval requests. No buyer was asked for a second owner decision. Both interrupted writes recovered with one receipt apiece. Of the 60 eligible buyers, 51 booked calls. Five missed discovery by the deadline and four had approvals due after day 28. The next scheduling experiment should prioritize leads based on the time left for discovery and owner review.

## Limits of the evidence

These are synthetic bookings. Three fixed product definitions use separate campaigns and calendars. Assignment happens before planning. The portfolio adapter registers temporary entries under the lab lock, updates the day 10 goal and restarts failed workers. Sales stop at booking. Product selection, shared resources, fulfillment and live customer behavior remain untested.

Three distinct ready replies were recorded through the free NVIDIA adapter. The local runner replays matching responses. Seven unfamiliar replies in the baseline and 15 in the retest lacked cached proposals and went to review. This measures offline coverage. It does not establish how a live model would interpret them. No Swan attempts or external customer messages were used.

Run python3 journey/test_atlas.py for the retest and comparison. Run npm run test:atlas from console with the lab running to verify Chrome, the live stream, the download, buyer selection and mobile width.

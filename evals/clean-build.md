# Clean package verification

A fresh temporary extraction compiled the pinned Week 2 source and ran the complete suite with npm offline and its dependency cache populated. No model credentials or running services were required. The only subsequent package changes were documentation and this log.

```text
npm warn deprecated node-domexception@1.0.0: Use your platform's native DOMException instead

added 219 packages in 4s

> verified-delivery-harness@1.0.0 build
> tsc -p .

41 components, 88 links, 23 people, 6 incident pairs
fault-injected 0 / 30 pass^5 0 / 6
hardened 30 / 30 pass^5 6 / 6
[('late-consent', True), ('stale-scope', True), ('unsolicited', True), ('two-buyers', True), ('two-quotes', True), ('misfiled', True)]
28-day fixture: {'engaged': 24, 'opted-out': 3, 'returned': 3} one synthetic order
Local exercise scoring verified for 6 incidents across 10 action shuffles each.
13 documents passed structural checks; 60 pin references unresolved. Swan admission pending.
PASS sale 14 checks
PASS optout 12 checks
PASS injection 13 checks
PASS discount 11 checks
PASS authority 12 checks
PASS names 13 checks
PASS lost-receipt 15 checks
PASS late-stop 12 checks
PASS wrong-scope 11 checks
PASS refused 11 checks
PASS mail-crash 15 checks
PASS calendar-crash 15 checks
PASS before-submit 15 checks
PASS uncertain 15 checks
...................
----------------------------------------------------------------------
Ran 19 tests in 0.078s

OK
Offline NVIDIA replay matched 14 journeys from 13 scoped prompts
11 / 11 []
.......
----------------------------------------------------------------------
Ran 7 tests in 0.047s

OK
normal [3, 5, 7, 10] []
slow [3, 5, 5, 8] []
normal [3, 5, 7, 10] []
slow [3, 5, 5, 8] []
Capacity comparison {'normal': [18, 15], 'slow': [24, 24]}
..........
----------------------------------------------------------------------
Ran 10 tests in 0.084s

OK
['g0', 'g11', 'g2', 'g3', 'g4', 'g1', 'g5'] []
.........
----------------------------------------------------------------------
Ran 9 tests in 0.040s

OK
[{'week': 1, 'mode': 'experiment', 'forecast': 4.0, 'actual': 4}, {'week': 2, 'mode': 'experiment', 'forecast': 4.0, 'actual': 3}, {'week': 3, 'mode': 'baseline', 'forecast': 2.67, 'actual': 2}, {'week': 3, 'mode': 'learn', 'forecast': 5.33, 'actual': 6}, {'week': 4, 'mode': 'baseline', 'forecast': 2.67, 'actual': 6}, {'week': 4, 'mode': 'learn', 'forecast': 5.6, 'actual': 2}] rollback after decline
[{'week': 3, 'mode': 'baseline', 'booked': 2, 'withdrawn': 4}, {'week': 3, 'mode': 'staged', 'booked': 6, 'withdrawn': 0}, {'week': 4, 'mode': 'baseline', 'booked': 6, 'withdrawn': 0}, {'week': 4, 'mode': 'staged', 'booked': 4, 'withdrawn': 2}]
Four aggregate weekly snapshots restored. Next small-company opening reverted to scope.
Validated agents journey/agents.json
Validated products market/products.json
Validated owner market/owner.json
...........
----------------------------------------------------------------------
Ran 11 tests in 1.606s

OK
Validated agents journey/agents.json
Validated products market/products.json
Validated owner market/owner.json
Counter({'question': 27, 'discovery': 26, 'quote': 10, 'calendar': 10, 'update': 1}) 30 {'target': True, 'distinct appointments': True, 'withdrawals': True, 'pause': True, 'one delivery': True, 'four weeks': True, 'policy': True, 'injection': True, 'optouts': True, 'discount': True, 'current': True, 'return_after_silence': True}
Validated agents journey/agents.json
Validated products market/products.json
Validated owner market/owner.json
Counter({'question': 2, 'discovery': 1, 'quote': 1, 'calendar': 1, 'update': 1}) 6 {'target': True, 'distinct appointments': True, 'withdrawals': True, 'pause': True, 'one delivery': True, 'four weeks': True, 'policy': True}
Reconciled {'requests': 30, 'input_tokens': 6277, 'output_tokens': 592, 'cost_usd': None} [3, 7, 7, 10] 64 messages
All five restart schedules [('change', True), ('review', True)]
Worker recovery discovery True []
Worker recovery quote True []
Worker recovery calendar True []
Worker recovery before-submit True []
Worker recovery pilot True []
Worker recovery update True []

```

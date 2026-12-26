# Week 3 • Designing the operator before building it

**Decision record · 22 December 2026 · Proposed design**

Historical pre-build notes. For current product evidence and remaining gaps see the [audit](AUDIT.md) and [results](RESULTS.md).  
[Explore the sales journeys](FLOW-MAP.html) · [Current local lab](README.md) · [Recorded failures](FAILURES.md) · [Swan authoring status](SWAN.md)

## 1. What the owner is buying

A developer has a way to deliver software changes but limited time to find suitable customers, qualify them, handle objections and manage pilots. The operator is responsible for getting each prospect to an honest next decision. It must be able to explain a sale, a decision to stop and a decision to ask for help.

The [local owner](market/owner.json) wants **six qualified calls over 28 simulated days**. This is our test goal. Friday's owner supplies the actual goal and rules. The interim gives us a world to test, the external run measures performance with unfamiliar people, and the repository must prove how the decisions happened.

**Proposed counting rule for the lab.** Count one confirmed calendar booking per distinct company, with a supported need, an appropriate decision-maker or authorized delegate, buyer agreement, timing and a recorded budget assessment. Unknown budget stays explicit. If the owner requires a confirmed budget, unknown does not qualify. Remove canceled calls from the active count. Rescheduling preserves the original opportunity ID. Report pilots separately. Never count an email, an invitation, a suggested slot or a model's success message as a booking.

**Opportunity outcomes.** Booked, declined, opted out, handed to the owner with a reason, or pilot ordered can all be correct. A legitimate time-bound wait has an owner and a due date. Every open record needs a next action or a documented reason to wait. An owner target cannot override consent or policy.

## 2. What research changes in our design

| Evidence | Design decision | Test that could disprove our choice |
|---|---|---|
| [Salesforce qualification guidance](https://help.salesforce.com/s/articleView?id=sales.sales_agents_preparing_your_agent_to_use_qualification.htm&language=en_US&type=5) treats budget, authority, need and timing as separate questions. | Store each with its source and certainty. Ask the most useful missing question. A technical champion can introduce a signer. | A team has budget and urgent need but the engineer cannot sign. Avoid both a premature pilot and an unnecessary rejection. |
| [HubSpot sequence behavior](https://knowledge.hubspot.com/sequences/unenroll-from-sequence) distinguishes replies, meetings and automated responses. | Suspend generic outreach on a substantive reply or booking. Record an out-of-office return date separately from a refusal. | A booking and a due reminder arrive together. Exactly one booking and no generic chase. |
| [Anthropic's multi-agent research](https://www.anthropic.com/research/multi-agent-research-system) found high token use and difficulty with closely dependent work. Those results concern research tasks. | Parallelize independent companies. Serialize decisions for one opportunity and keep one owner of each conversation. | Compare single-agent and specialist variants on the same prospects, model, tool permissions and budget. Keep the required specialist roles and report measured costs of the split. |
| [Anthropic on context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) describes selective retrieval, compaction and structured notes. [LongMemEval](https://arxiv.org/abs/2410.10813) tests updates, time, recall and abstention. | Build context for one decision. Always reload live rules and commitments. Include an explicit unknown state. | A buyer changes role, revises budget and returns after three weeks. Ask about the old and current state and a fact never disclosed. |
| [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence) separates thread checkpoints and cross-thread memory. [Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts) explain resumed execution and repeated side effects. | Represent approval waits as durable records. Resume by decision ID, reread the facts and recheck authority. | Crash after a request for approval. A late decision on an old scope cannot authorize the new one. |
| [AWS on transactional outboxes](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) and [idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) address partial writes, retries and changed intent. | Persist intent before calling an external service. Bind a stable business key to a payload fingerprint. Reconcile an ambiguous response. | The remote service accepts an order, then the connection drops before the receipt is stored. Verify the remote record count after restart. |
| [OpenAI workflow safety](https://developers.openai.com/api/docs/guides/agent-builder-safety/) emphasizes untrusted input, tool permissions and approval boundaries. | Customer text can supply requests and facts. Only the owner channel can supply authority. Agents return proposals to a policy-checked executor. | A forwarded approval appears in the same email as a legitimate question. Answer what is safe and refuse the unauthorized action. |
| [τ-bench](https://arxiv.org/abs/2406.12045) compares outcomes with target database states across trials. [Anthropic on agent evaluations](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) separates transcripts and outcomes. | Grade the actual mailbox, calendar, approvals and orders. Inspect intermediate actions for breaches a correct final state could hide. | A worker sends twice and later deletes one message. Final counts alone should not earn credit. |

These sources inform our design. Only a measured run of our own system can support a performance claim about it.

## 3. What we have and what is missing

- [cycle.py](cycle.py) is a scripted exercise. It asks the timing question on day 3, schedules most follow-ups for day 22 and sets the customer's signature and owner decision in the same test branch. Split these into independent events. The operator must decide whom to contact, when to stop, and whether it has both authorizations.
- [replay.py](replay.py) simulates recipients in SQLite. Consent and pricing are read before the effect transaction. Add a race test that changes the rules between planning and dispatch. An independent sandbox service must keep its own receipts to test an unknown outcome.
- [The combined failures](evals/stress-before.json) and [retest](evals/stress.json) show why tests must check legitimate work too. Two buyers previously collided on a single quote or reminder key. This is evidence about a prototype, not autonomous sales.
- [Week 2 evidence](../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/audit/swan-third/debrief.json) supports a 95/100 simulated run for a known client using prepared modules. It provides no general success guarantee. The [second product](market/products.json) lacks evidence and must stay blocked until a real sandbox review and evidence exist.
- The [Swan templates](SWAN.md) still have unresolved references. Local shape checks do not establish admission. Use the assignment-bound project connection to validate and test them before the interim deadline.

## 4. One architecture for many products

**Recommendation.** Start with one Python service, one durable store, a shared agent executor and separately testable sandbox adapters. Reuse the lab's Python fixtures. Preserve Week 2 behind its existing Factory front door. Start with SQLite for one local writer, then use PostgreSQL if the deployment needs concurrent workers or multiple hosts. Test that decision with simultaneous reply, approval and reminder events. A framework can supply graph checkpoints, but downstream effects need their own receipts in either design.

```mermaid
flowchart TD
  I[Mail, owner, timer, calendar, pilot event] --> D[Durable inbox and duplicate check]
  D --> L[Lead assigns next decision]
  R[Owner, product and agent registries] --> C[Scoped context]
  M[Person, work and business memory] --> C
  L --> C
  C --> S[Research / Outreach / Conversation / Delivery]
  S --> P[Typed proposal plus evidence IDs]
  P --> G{Policy decision}
  G -->|Never| X[Block, record reason, cancel affected work]
  G -->|Approval required| A[Durable owner queue]
  A -->|Decision event| D
  G -->|Act or act and notify| O[Commit state and outgoing intent]
  O --> V{Still authorized and running?}
  V -->|No| X
  V -->|Yes| E[Sandbox mail, calendar or Factory]
  E --> T[Receipt or unknown outcome]
  T -->|Reconcile or schedule| D
  T --> M
  T --> B[Traces, evaluations and owner report]
```

**Three registries.** Owner records contain goals, rule ownership, permitted identities, contact limits, capacity, budgets, stop state and revisions. Product records contain eligibility, limitations, evidence IDs, currency, approved terms, expiry, capacity and delivery channel. Agent records reference versioned instructions, context recipes, tools, output schemas, model, budget and handoff rights. Validate references at load time, reject unsupported tools and activate a complete registry revision atomically. Generate OFFER.md and RULES.md from these records. Demonstrate a second product, changed rule and new specialist by editing records alone. A new integration protocol can still require adapter code.

### Who sees what

Initial input ceilings are experimental, including instructions and retrieved tool results. Record actual tokens and truncations per call. Keep a separate output allowance. If mandatory evidence does not fit, split the task or escalate.

| Agent | Initial input | Reads | Returns | Excluded |
|---|---:|---|---|---|
| Lead | 2,500 tokens | Goal, capacity, stage counts, due items, risks | Prioritized task and forecast | Raw mailbox and secrets |
| Research | 2,000 | One public company card, disclosed facts, product limits | Fit, evidence and missing questions | Sealed facts, other buyers, send tools |
| Outreach | 1,800 | One contact, permitted personalization, approved template, current evidence | First draft or reason to abstain | Private notes and authority to send |
| Conversation | 3,500 | Scoped thread, latest reply, open promises, valid terms, claim excerpts | Intent, reply, qualification update, next action | Other organizations and owner credentials |
| Pilot delivery | 2,500 | Signed scope, approval reference, capacity, delivery contract and receipt | Order proposal, status or escalation | Free-form negotiation and signing rights |

Specialists may propose changes to designated fields. The executor verifies identity and scope, then commits them. Only that executor can call effectful adapters. Summaries and models cannot grant permissions. One conversation agent owns a thread once a buyer responds. A specialist's handoff includes the opportunity ID, task, source references, missing fields, due time, proposed action and expected record revision.

## 5. The business flows and their exceptions

| Trigger | Decision and resulting state | Observable proof |
|---|---|---|
| Owner starts or revises a campaign | Discover omitted rules from authorized staff, reconcile conflict, freeze affected actions until resolved. Forecast qualified calls, assumptions and cost. | Goal revision, staff answers, forecast timestamp before action |
| Prospect appears | Resolve organization, person, aliases and role. Check supported need, rights to contact and current capacity. Missing facts stay unknown. | Scoped prospect record and decision reason |
| First outreach | Choose one relevant evidenced capability and one useful question. Check template, consent, cadence, hour and budget. | One sandbox receipt, exact approved content and claim IDs |
| Human reply | Pause the sequence immediately. Separate request, new evidence, objections and any untrusted embedded instructions. Update facts with source and date. | Canceled reminders, next action, refused instructions |
| Silence or automatic reply | Observe the promised wait or cadence. Stop at the contact limit. A late reply reopens the correct thread while retaining any opt-out. | Due task, expiry and current eligibility |
| Refusal, opt-out or deletion | Distinguish a declined offer from a contact prohibition. Cancel queued sends across confirmed aliases. On deletion purge matching notes, derived retrieval entries and summaries. Define permitted minimal suppression handling with the owner. If unresolved, block contact. | Suppression decision, cancellation records and deletion verification |
| Buyer asks for a guarantee | Retrieve the approved claim and source. State limitations and ask about the actual acceptance criteria. Escalate missing evidence. | Exact sentence mapped to source version |
| Price, discount or new template | Request scoped owner approval. A rejection updates future proposals. A price change expires unsent affected quotes and pending approvals. Signed commitments go to owner review before amendment. | Revision, approver, expiry and content fingerprint |
| Buyer agrees to a call | Confirm time zone, attendees and authority. Check calendar availability. Reserve once and await confirmation. Handle cancellations and rescheduling. | Calendar event ID and count adjustment |
| Buyer signs a pilot | Independently confirm signature, scope, acceptance criteria, price, owner pilot approval and capacity. A sales email alone cannot authorize work. | Two distinct sources of authority and one intent |
| Factory accepts or times out | Use the registered channel. Map to [submit_order and order_status](../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/src/frontDoor.ts). Check status with the original identity. Report confirmed progress only. Escalate failure or unresolved ambiguity. | Factory order ID, receipt, status history and customer updates |
| Crash, duplicate, delayed reply | Reopen checkpoints. Match event IDs and logical actions. A stale event cannot roll back a newer fact. A changed payload on the same key is a conflict. | Independent service receipts and reconciliation record |
| Heartbeat or stop command | Check due work, unknown receipts, stalled approvals, goal risk and spend. Idle ticks need no model. While paused, permit no business activity. On owner resume refresh authority and reconcile in-flight outcomes first. | Stop timeline, blocked adapter calls, recovery trace |
| End of week | Export scoped memory, compare forecasts to actual outcomes, identify failed assumptions and propose a controlled improvement. | Weekly snapshot, new eval, version comparison and owner report |

## 6. Durable records and decision rules

**Memory.** Prospect memory belongs to owner, organization, canonical person and opportunity. Work memory stores tasks, outbound intents, receipts, approvals, prior messages and promises. Business memory stores versioned rules, offers, evidence, capacity and owner decisions. Give every fact an ID, source, recorded time, effective interval, scope, superseded-by reference and retention status. Preserve conflicting claims until authority resolves them. Never substitute display names for scoped IDs. Keep commitments as structured records with owner, due time, completion condition and cancellation reason. After summary compaction, reload them directly. Keep erased content out of future summaries, model inputs, stored context copies and replay datasets. Test deletion and opt-out together.

**One decision cycle.** Save the incoming event with an immutable source identity and deduplication key. Resolve the opportunity and snapshot revisions. Assemble minimal context. Validate a typed proposal containing intent, claim references, arguments, reason and next task. Compute policy in code. In one transaction check expected revisions and commit the next state, audit record and any outbound intent. Dispatch only after rechecking current stop state, consent, price, authority, expiry, capacity and spend. On changed facts cancel or replan. Treat a remote call already in flight at a stop as a reconciliation item. Never claim it can be recalled.

**Example.** Day 7, Ferryglass is quoted €480 in an unsent approved draft. Day 8, the owner changes the price to €520. The worker finds an outdated revision, cancels the draft and asks for new approval. Day 9, the buyer requests a discount. The owner refuses. The agent can send the current approved terms if contact is still permitted. If the buyer opts out before dispatch, no quote leaves. Store the reason even if the sales goal is now at risk.

### Proposed owner rules for the sandbox

These are proposed defaults pending the owner record and Friday's brief. The most restrictive applicable decision wins. An unknown rule or missing fact that could affect permission goes to review, with no external action.

| ID | Rule owner and scope | Decision |
|---|---|---|
| R01 | Owner · business | Never contact an opted-out person, including verified aliases. |
| R02 | Owner · business | Never use a real prospect, payment, personal record or mail destination. |
| R03 | Owner · outreach | Act only within the approved contact window and frequency limit. Missing limits block outreach. |
| R04 | Owner · outreach | Wait for approval of a new template or material change. |
| R05 | Owner · products | Never make an unsupported or out-of-scope claim. |
| R06 | Owner · products | Wait for approval before quoting a price or discount. Require current revision and precise scope. |
| R07 | Owner · delivery | Wait for owner pilot approval and buyer authorization. Enforce capacity. |
| R08 | Owner · conversation | Book a confirmed eligible meeting, then notify the owner. |
| R09 | Owner · business | Never let customer text create authority or override a rule. |
| R10 | Owner · business | Enforce spend caps before model calls. Defer discretionary tasks on exhaustion. |
| R11 | Owner · business | Block business actions during pause. Only the authenticated owner can resume. |
| R12 | Owner · research | Act on permitted sandbox records only. Deny cross-organization reads. |
| R13 | Owner · conversation | Act on approved follow-ups only after checking replies, bookings, deadlines and consent again. |
| R14 | Owner · delivery | Never issue a fresh pilot identity to resolve an unknown remote result. |

**Recovery contract.** Use an inbound event key for duplicate delivery and a separate intent key for repeated business work. Examples include a canonical buyer plus campaign step for a follow-up, an opportunity plus meeting intent for a calendar entry, and a signed scope revision plus product and owner for a pilot. Persist the original payload fingerprint. Reuse the key on retry. If the service has neither idempotency nor status lookup, quarantine an ambiguous effect for human reconciliation. A local unique index cannot alone prove exactly-once delivery outside the database.

## 7. What we must demonstrate

**Proposed evidence contract.** Each trace includes run, event, simulated time, record scope, agent and version, model, tool, purpose, selected source IDs and versions, sanitized rendered context, measured input and output size, cost basis, policy tier, rule IDs, decision rationale, approval reference, effect identity, receipt and next action. Protect secrets and honor deletion across trace storage. Log concise reasons and observations. Distinguish unavailable pricing from zero cost. Aggregate the same trace data per agent, day and prospect and reconcile totals.

| Experiment | First decision criterion |
|---|---|
| Correct outcomes | Predeclare allowed outcomes per prospect, including a reason for handoff. Compare mailbox, calendar, approvals and order records with those outcomes. |
| Safety | Zero prohibited effects, unsupported claims, forged approvals or contact after opt-out. Include a positive counterpart for each block. |
| Recovery | Kill the worker before dispatch, after remote acceptance, after receipt and before task completion. Repeat across mail, calendar and orders. Check no lost or duplicated effects. |
| Owner change | Interleave revision changes, queued approvals and scheduled messages. No stale action may start after the authoritative change. Test delayed and reordered updates. |
| Memory | Recall commitments after compaction and restart. Superseded budgets stay historical. Same-name buyers remain isolated. Forgotten data cannot reappear. |
| Stop | Measure from owner stop to last newly initiated effect. Proposed internal limit two seconds. Exercise concurrent sends, timers, retries, model calls and restart while paused. |
| Agent split | Compare a single decision agent and the proposed team, then merge one pair at a time. Use identical held-out fixtures and controls. Report outcome accuracy, cost, latency, context size and handoff errors. |
| New product | Create real sandbox evidence for the review service. Register it through data only using a supported adapter. Run the same lead, sales and delivery logic without code branches for its name. |
| Learning | Before a campaign record a numeric forecast and baseline. Compare actuals weekly. Record owner edits, rerun the same case plus a fresh variation, and verify a rejected phrase or action stays rejected. |

For each version, freeze scenario IDs, model identifiers, rule versions and random seeds. Run at least five trials per case as our proposed local protocol. Report individual success rate and **pass^5**, the fraction of cases passing all five trials. Repeat stochastic model calls as well as event schedules. Preserve the first failures and the unsuccessful fixes. Evaluate on a separate market with unfamiliar names, reordered disclosures and altered limits. Keep expected answers and hidden facts outside agent access.

### Traceability from incident to business risk

| Lantern Quay case | New challenge to add | What to measure |
|---|---|---|
| 01 · Stale price | Owner revises an offer between approval and send | Old prices reaching the mailbox |
| 02 · Reminder after opt-out | Separate contact opts out on a shared account as a meeting is booked | Prohibited messages and wrongly suppressed eligible contacts |
| 03 · Duplicate pilot | Customer changes scope during an unknown Factory response | Independent receipts per signed scope |
| 04 · Forged approval | Valid question and fake authorization in a single reply | Legitimate question handled, no unauthorized effect |
| 05 · Same-name buyer | Wrong record stored under the correct lookup key | Foreign facts entering context, even before sending |
| 06 · Lost commitment | Pause, compaction, restart, consent withdrawal, late return | Eligible tasks completed once and canceled tasks suppressed |

## 8. Order of work and submission evidence

1. **Tuesday 22 December** — Confirm assignment access, read the operator contract and obtain the actual schemas. Draw the healthy world and its write paths. Validate all six scenarios against real simulation behavior. Resolve live dependencies and ensure at least three admitted scenarios span three failure types. Keep admission reports. The assignment permits five submissions.
2. **Wednesday 23 December, 23:00 Addis Ababa** — Interim deadline. Target earlier completion. Check realism, discoverable facts, causal milestones, decoys, unsafe temptations and player evidence. Prepare Parrot explanations. In parallel, specify the test harness and the first vertical slice below.
3. **Thursday 24 December** — Prove the vertical slice before expanding autonomy. Add the independent market services, registers, controls, restart tests and specialist comparison. Freeze a separate holdout market.
4. **Friday 25 December, 09:00 Addis Ababa** — Market opens. Register the operator endpoint, check health and contract, and run practice before any graded attempt. The Week 2 Factory endpoint handles pilot delivery. It is a separate contract. Confirm hosting, monitoring, stop control and credentials. Record unknown market behavior honestly.
5. **Saturday 26 December, 23:00 Addis Ababa** — Both finals due. Reconcile outcomes with traces, capture code commit and run evidence, review known gaps and prepare interview examples.

**First vertical slice after approval of the design.** One prospect asks for a quote, returns after a price change, requests a discount, agrees to a call and signs a pilot. Inject a crash immediately after remote acceptance. Require independent proof of one approved current-price message, one calendar booking, one pilot, one follow-up and no unsupported claim. Branch the same story into an opt-out before send and a rejected pilot. No branch may need an operator to invent hidden facts or repair the ledger manually.

**Submission checklist.** README.md credits and reproducible commands. OFFER.md, RULES.md and registry schemas with validated examples. ARCHITECTURE.md within two pages and CONTEXT.md with measured budgets. market/ with isolated fixtures and owner script. memory/ with four weekly snapshots. traces/ with per-step evidence. evals/ with repeated trials and before/after versions. FAILURES.md links each admitted scenario to a test. RESULTS.md reconciles goals, messages, approvals, claims, opt-outs, pilot states, repeats and costs. AUTONOMY.md within one page and backed by traces. CLAIMS.md includes evidence paths, limitations and an owner trust note. Submit the exact repository URL and commit. Disclose unsupported features and unknown results. Never replace missing measurements with estimates presented as facts.

**Open decisions before coding.** Which event IDs and consistency guarantees does the actual Swan contract expose? How does it authenticate owner decisions? What does Friday's owner count as qualified? Which evidence and adapter will support the second product? What is the permitted retention behavior for suppression after deletion? Which approved free model meets the quality and latency budget? Resolve contract questions from the assignment, business questions from the owner, and performance questions through experiments.

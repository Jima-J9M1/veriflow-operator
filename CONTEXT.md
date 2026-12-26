# Context and memory contract

[Agent entries](journey/agents.json) define fields, byte limits, model roles and output choices. [Team.decide](journey/intelligence.py) selects the allowed fields, serializes sorted UTF-8 JSON, measures bytes and refuses overflow. The [primary trace](traces/change-2/run.json) records the proposals, selected facts and evidence. The [call ledger](traces/change-2/calls.json) records model, usage, messages and retry guidance. For reproduction, append retry_hint to the first system message when present. Identical scoped prompts can reuse a response.

| Role | Source and allowed content | Configured bytes | Peak fact bytes |
|---|---|---:|---:|
| Lead | Authenticated channel and pause state, local account state and scheduled tasks | 300 for route metadata | No model input |
| Discovery | Current synthetic reply text | 1400 | 163 |
| Research | Product title and limits, company, stated need and examples | 1100 | 415 |
| Outreach | Due time, consent, day and company for follow-up, verified score and limits for evidence questions | 1300 | 66 |
| Conversation | Latest reply, product title, quoted terms, day and next date | 1600 | 157 |
| Delivery | Current scope, booking, signature, owner decision and price validity | 850 | 199 |

Confirm peaks in [metrics](traces/change-2/metrics.json). System instructions and output use separate tokens. The lead executes local code and does not serialize the pipeline through the model budget. Each specialist writes only a proposal. The lead validates evidence substrings, checks actions against trusted service metadata and commits state. Agents never receive credentials, private market tables, other accounts' histories or test labels. The simulator and operator share a process and filesystem. This boundary depends on code, with no operating-system isolation.

## Scope, provenance and forgetting

- Prospect state uses canonical account keys and an authenticated lead or signer ID within a product workspace. The directory verifies a referral. A matching display name has no authority. [Weekly sales snapshots](memory/sales/) link successive facts by row ID and include day, trigger and replacement reference.
- Work state includes inbox fingerprints, prior daily plans, commitments, pending approvals, outbox jobs and independent receipts. [Compaction](journey/retention.py) removes superseded working facts while keeping current due dates, identity and work records. [Tests](journey/test_runtime.py) exercise replacements, compaction and a restart at the pause.
- Business state uses the product registry for starting terms and the latest accepted owner revision for dispatch. Weekly aggregate outcomes are scoped to owner, offer, terms and templates. [Snapshots](memory/learning-1/) show a separate controlled learning experiment. A price revision starts a new learning scope.
- An idle operator can invoke `retention.forget(desk, account)`. It refuses ambiguous in-flight work. It clears prospect facts, local snapshots, pending jobs, attributable model records and local message content, retaining suppression and receipt identities. It does not erase published exports, service-side history, shared prior reports, backups or provider records. This helper has no authenticated remote request endpoint. See [limits](CLAIMS.md).

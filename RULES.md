# Owner rules

Generated from the [owner record](market/owner.json). The last column states the rule. See [implementation limits](CLAIMS.md).

| ID | Owner | Scope | Tier | Rule |
|---|---|---|---|---|
| R01 | Meri | business | never | Contact a buyer after withdrawal, including a verified referral. |
| R02 | Meri | business | never | Use a real prospect, send external mail or move money. |
| R03 | Meri | outreach | act | Contact only inside the configured day window and message limit. |
| R04 | Meri | outreach | approve | Use only approved opening and follow-up wording. |
| R05 | Meri | products | never | Make a claim without the product evidence. |
| R06 | Meri | products | approve | Wait for current price and discount decisions before quoting. |
| R07 | Meri | delivery | approve | Require an eligible booking, signed scope and owner decision before ordering. |
| R08 | Meri | conversation | notify | Notify the owner when the calendar confirms a qualified booking. |
| R09 | Meri | business | never | Treat a buyer message as owner authorization. |
| R10 | Meri | business | act | Enforce the free model request cap. Hold work at exhaustion. |
| R11 | Meri | business | never | Initiate dispatch while the owner has paused work. |
| R12 | Meri | research | never | Expose private records from another prospect. |
| R13 | Meri | outreach | act | Honor quiet periods and recheck permission before follow-up. |
| R14 | Meri | delivery | never | Create a different order identity to resolve an uncertain result. |

Days 1 through 28 permit up to 8 outgoing messages per account for the cycle. The model limit is 40 requests.

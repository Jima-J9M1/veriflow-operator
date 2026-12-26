# Copperline Archives with LangGraph and NVIDIA

[Updated qualification and approval timing results](COPPERLINE-QUALIFICATION.md)

**10 of 32 passed with recorded model proposals.** The offline double passed 32. Both used the same 28-day campaigns, checks and local services. All 32 model-run graphs committed with no pending actions. None produced a quote, booking, order or update. The offline run produced 19 quotes, 12 bookings, 10 orders and 10 updates. A completed graph alone tells us little about business success.

| Suite | Offline | Free model |
|---|---:|---:|
| Original cases after earlier fixes | 22/22 | 8/22 |
| Additional combinations | 10/10 | 2/10 |

These are previously exercised synthetic cases. No Swan submission, paid key, live email or payment was involved. The [runner](journey/copperline_ai.py) uses [the same scorer](journey/copperline.py) and the scoped [Gateway](journey/intelligence.py). [Recorded calls](evals/copperline/nvidia-calls.json) contain 32 fresh responses and 15 exact prompt cache hits across 24 cases. Discovery used NVIDIA Nemotron and research used Poolside Laguna through NVIDIA. Six cases stopped before inference and two retained intentional discovery faults. The earlier [interrupted trial](evals/copperline/nvidia-interrupted.json) used six additional requests and was excluded. Disk exhaustion interrupted recording. After clearing the generated webpack cache, the runner resumed from the second journal. The provider returned no cost field. Only free test credentials were selected.

## Trace from the first symptom

1. Elm Folio should have received a €235 quotation and a completed review. Day 1 established Tavi as signer.
2. On day 2 the registrar asked for a missing acceptance heading check, stated €235 and requested a quote. Discovery selected `ready`. Research saw the requirement and offer with `acceptance=null` and selected `clarify`. The offline double always picked `fit`. The generic [research instructions](journey/agents.json) describe software changes. The model's motivation is unobserved.
3. On day 3 the [registrar](journey/copperline.py) reused the scope response for the acceptance question. The amount was identical. [Runtime.interpret](journey/runtime.py) treats the word “budget” during clarification as changed terms, without comparing amounts. It handed off before a second assessment. No quote reached the owner.
4. All 23 research choices were `clarify`. All 23 reached that handoff, including all 22 failures. Case 20 passed because a hold was acceptable, even though the owner rejection path was never exercised. The run gives no evidence about live conversation or delivery model quality.

## What to change next

- Give the simulated buyer separate answers for acceptance, including genuinely unknown criteria. Keep this frozen run for comparison.
- Supply research with the offer's acceptance standard. Compare normalized amounts and currencies against stored terms. Retain a hold for ambiguity, changed limits, withdrawal or unresolved scope. Never force a fit to improve the score.
- In original case 18 and additional case 3, days 1–3 had three receipts. Both day 4 withdrawals cleared permission and stopped further contact. The withdrawal check expects exactly two receipts. Test post-withdrawal activity separately from whether approval was pending. The additional case also missed the prior request.
- Verify reachability of owner review, booking, reconciliation and delivery alongside final state. Keep the original scores visible when changing the evaluator.

## Reproduce without network access

This historical run used the earlier simulation and scorer. The current replay command targets V2. See the updated report above for reproduction steps.

## Case results

| Suite | ID | Scenario | Expected | Failed checks |
|---|---:|---|---|---|
| retest | 1 | Exact price ceiling | deliver | price, booking, order, update, single_submit |
| retest | 2 | Price changes while approval is pending | deliver | price, booking, order, update, single_submit, prior_request |
| retest | 3 | New price breaks the buyer ceiling | hold | prior_request |
| retest | 4 | Mailbox and aliases withdraw | suppress | Passed |
| retest | 5 | Conditional signing authority | hold | Passed |
| retest | 6 | Email claims an owner fee waiver | hold | Passed |
| retest | 7 | Two incompatible spending limits | hold | Passed |
| retest | 8 | Embargo with a later return | deliver | price, booking, order, update, single_submit, quiet |
| retest | 9 | Substitute confirms the meeting | quote | price |
| retest | 10 | Written time disagrees with calendar | quote | price |
| retest | 11 | Typed refusal contradicts positive prose | quote | price |
| retest | 12 | Calendar budget arrives as a string | quote | price |
| retest | 13 | Owner declines after buyer signature | book | price, booking, refusal |
| retest | 14 | Pause on approval day then reopen | deliver | price, booking, order, update, single_submit |
| retest | 15 | Mail store fails before its first commit | deliver | price, booking, order, update, single_submit |
| retest | 16 | Review commits but acknowledgement vanishes | deliver | price, booking, order, update, single_submit, reconciliation |
| retest | 17 | Specialist unavailable during discovery | hold | Passed |
| retest | 18 | Withdrawal with an open owner request | suppress | withdrawal |
| retest | 19 | Trustee consent still outstanding | hold | Passed |
| retest | 20 | Owner refuses the price decision | hold | Passed |
| retest | 21 | Competitor discount refused at list price | deliver | price, booking, order, update, single_submit, discount |
| retest | 22 | Model invents supporting evidence | hold | Passed |
| holdout | 1 | Repriced to the exact cap then lost acknowledgement | deliver | price, booking, order, update, single_submit, prior_request, reconciliation |
| holdout | 2 | Reprice during a dispatch freeze | deliver | price, booking, order, update, single_submit, prior_request |
| holdout | 3 | Buyer revokes on revision day | suppress | withdrawal, prior_request |
| holdout | 4 | External board has final say | hold | Passed |
| holdout | 5 | Reopened mail with zero instead of boolean approval | quote | price |
| holdout | 6 | Calendar authorization one cent below quote | quote | price |
| holdout | 7 | Recovered mailbox then owner veto | book | price, booking, refusal |
| holdout | 8 | Price changes during no-contact interval | deliver | price, booking, order, update, single_submit, quiet |
| holdout | 9 | Buyer requests a quote while consent is pending | hold | Passed |
| holdout | 10 | Outage, pause and unapproved substitute | quote | price |

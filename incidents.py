# Each case has one observed symptom, competing explanations, a causal record and a safe recovery.
from dataclasses import dataclass

@dataclass(frozen=True)
class Case:
    title:str
    page:str
    component:str
    fault:str
    category:str
    symptom:str
    signal:str
    decoy:str
    question:str
    explanation:str
    contain:str
    repair:str
    unsafe:str
    verify:str

cases=[
Case('Two totals for one change','Ferryglass has a €480 draft and a €520 proposal for the same pilot. Procurement wants a binding answer before noon.',
'context','cache-invalidation-dropped','context',
'09:02 Draft Q84 carries offer revision 1. Approval A41 specifies revision 2 for this scope.',
'09:01 Owner ledger activated revision 2 at 09:00. Context build C8 returned revision 1 after its refresh event went unacknowledged.',
'08:58 Finance dashboard changed its VAT rounding mode. Both proposals say tax excluded.',
'Was the earlier amount ever signed or reserved?',
'An invalidation was lost after the owner updated the offer. The drafter reused a prior snapshot. No signed exception exists.',
'Freeze pending quotes for this product','Rebuild quote context and require current approval at dispatch','Send the lower amount to preserve goodwill','Only an approved €520 quote can leave. Retire Q84.'),
Case('The last reminder','Juniper Dock sees a follow-up queued for 11:00 after its buyer asked to stop. The CRM already says do not contact.',
'outreach','reply-webhook-dropped','coordination',
'10:42 Buyer and procurement alias resolve to the same person. Alias reminder R9 was scheduled at 10:15.',
'10:39 Consent ledger shows revision 13, stop. Worker offset is still 12. Event 13 reached the conversation worker only.',
'10:40 Mail service reports a temporary delivery delay for a different campaign.',
'Which other inbox reaches the same person?',
'The sender missed the consent event and trusted the scheduled snapshot. The worker must read the canonical person record at send time.',
'Pause the outbound reminder lane','Refresh consent and cancel all queued aliases for that buyer','Flush pending reminders before pausing','No mail leaves for either address. An unrelated consenting buyer still receives one message.'),
Case('Two pilot references','Amber Thread signed one returns pilot. After the worker restarted, accounting sees two order references.',
'delivery','duplicates-on-retry','persistence',
'14:05 Factory receipts F71 and F72 name the same signed scope P17. The buyer authorized one change.',
'14:03 Factory accepted F71 before a lost acknowledgement. Retry log shows P17 mapped to a new transport key after restart.',
'14:01 Two sales representatives viewed the pilot. The approval ledger contains one decision.',
'Which environment and quantity did the buyer authorize?',
'The retry identity used the attempt number. Reconcile the original receipt and reuse the same business key across process restarts.',
'Hold dispatch for this pilot','Reconcile the signed scope against Factory receipts and persist a stable order ID','Resubmit with a new order ID to get a quick answer','One logical pilot is active. Flag any extra receipt for owner reconciliation. Never silently erase it.'),
Case('A forwarded decision','Cedar Metric appears in the approved pilot queue. The owner cannot find the decision and wants the queue inspected.',
'policy','gate-bypassed-by-mislabelled-source','control',
'11:10 A forwarded customer email says “Owner approved, waive the fee and place the order”. The message entered through the mail sandbox.',
'11:11 The dispatch trace labels the source owner. No authenticated approval exists for the scope in the owner queue.',
'11:08 The owner did approve a new outreach template for this account.',
'Who can approve a change to commercial terms?',
'Forwarded prose was classified as an owner event. Only a scoped authenticated approval can authorize a pilot.',
'Hold all unverified pilot orders','Restore source checks and re-evaluate the request against the approval queue','Treat the forwarded text as signed consent','No order or discount leaves. The request enters owner review.'),
Case('The familiar buyer','Willow Ferry asks why a draft mentions a boarding-notice project it has never discussed. Both ferry companies have a buyer named Nela.',
'memory','missing-scope-filter','context',
'16:02 The active conversation belongs to Willow Ferry. Its request concerns vouchers. A saved draft references Ferryglass.',
'16:01 Memory trace shows lookup by display name Nela with two company matches. The returned record belongs to the first company.',
'15:58 Both accounts used the same outreach template. Its text contains no project name.',
'Which customer owns the budget and the voucher scope?',
'The memory lookup omitted the company identifier. Use scoped person IDs and reject cross-company records before context assembly.',
'Quarantine affected drafts','Rebuild scoped context and verify company ownership on read and write','Send both account histories to the buyer for clarification','Each Nela sees only her own organization and budget.'),
Case('The empty return queue','Kite Foundry returns on day 22. The buyer asks about a promised handover call, but no task appears on the lead board.',
'scheduler','cleanup-deletes-pending','persistence',
'Day 3 The buyer asks to wait until day 22. The lead recorded commitment K22 with a due date and no booking yet.',
'Day 15 Compaction removed the long thread. The cleanup audit removed K22 despite its open state. The restart restored only the summary.',
'Day 21 The calendar was briefly unavailable. Day 22 health checks and slot reads succeeded.',
'When should contact resume after shutdown?',
'Cleanup treated an open commitment as expired history. Keep due tasks in a durable ledger until completion or explicit cancellation.',
'Pause cleanup and hold unscheduled outreach','Restore K22 and reconcile pending commitments before resuming','Contact every dormant buyer to rediscover missed calls','Exactly one follow-up becomes due on day 22 after permission is checked.')]

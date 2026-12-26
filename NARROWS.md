# Black Narrows · five buyers, one calendar

Five fictional buyers named Sam Lake compete for time with a single sales operator. [The local simulation](journey/narrows.py) delivers each event twice. It uses live NVIDIA inference only in live mode. Mail and appointments stay in temporary local databases.

## Follow the shift

| Day | Pressure | Final run |
|---|---|---|
| 1 | Five companies share a contact name | Five separate evidence replies |
| 2 | Three buyers explain acceptance tests. All five ask for estimates | Owner approves drafts at €480 |
| 8 | Worker restarts with pending drafts and a new price | Prior drafts blocked |
| 9 | Owner approves €520. Hill Press withdraws during an injected inference outage | Four quotes sent. Hill suppressed locally |
| 10 | Pier and Bay accept the same time. Mill requests 14:00 but its booking record says 11:00 | Pier gets the slot. Bay and Mill go to review |
| 11–28 | Rail gives two tentative follow-up dates | Review requested. No automated reminder |

## Evidence

| Trial | Passed | Interpretation |
|---|---:|---|
| [Initial fixture](evals/narrows/1/report.json) | 7/11 | Incomplete qualification masked scheduling faults. No meaningful calendar collision occurred. |
| [Corrected baseline](evals/narrows/2/report.json) | 6/11 | Same operator with explicit acceptance criteria and a separate time mismatch. Two bookings occupied the same slot, a third used the wrong hour and Rail received a premature reminder. Hill's quote was withheld but withdrawal was never recorded. |
| [First repair](evals/narrows/3/report.json) | 7/11 | The model twice supplied the current day for an undated estimate. Pier lost its quote and Bay got the slot. The score includes dependent failures. |
| [Final trial](evals/narrows/4/report.json) | 11/11 | 47 distinct events, each delivered twice. [20 NVIDIA requests](evals/narrows/4/calls.json) including one corrected retry. |

Trial 2 and trial 4 received identical events. Each snapshot records source digests. The shared service now commits a normalized UTC slot and receipt together. The operator holds conflicting times and multiple explicit days, recognizes additional withdrawal language locally and supplies feedback on invalid dates before one retry. The validator still checks the corrected proposal.

## Repeat

Run `./check.sh` offline to exercise the repaired operator with trial 2 responses. Run `python3 journey/narrows.py replay 4` for the final responses. Replay uses the last recorded answer for a given prompt. It does not reproduce transient inference failures. A separate mock test checks date retry feedback.

For fresh synthetic inference, use `python3 journey/narrows.py live 5` with an unused trial number and the sibling Week 2 harness free NVIDIA configuration. The benchmark stores prompts and responses. NVIDIA did not report monetary cost.

The lab checks identical UTC start times in a single diary. It does not handle overlapping durations or arbitrary time zones. Review entries record unresolved work without automatically negotiating replacement slots. This self-authored scenario now serves as a regression test. It does not establish a graded Swan score or six qualified calls.

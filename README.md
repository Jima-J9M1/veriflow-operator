# VeriFlow · TRP2 Week 3 operator agent

VeriFlow is a sales operator agent for a fictional software company. It reads buyer email and owner instructions, plans the next step, checks policy, consent and approvals, then acts through sandboxed CRM, calendar, mail and order services. It verifies each effect by reading it back. Every company, contact, price and payment in this repository is fictional.

The repository covers the two parts of the Week 3 challenge:

1. **The world (interim).** Lantern Quay is a market with 41 components, 88 connections, 20 people at ten companies, and six incident scenarios with public and sealed halves. Swan admitted all six on 22 December 2026.
2. **The operator (final).** A durable, restartable agent that ran in the Sim Hours Market Week through the relay endpoint.

## Results

| Run | Date | Score | Notes |
|---|---|---:|---|
| Graded Market Week run 1 | 26 Dec 2026 | **71/100** | 15 of 22 cases correct. Misses: booking requests, a claimed discount, a direct order, the owner's size rule, a small-company order. Two events never arrived because the network dropped. |
| Practice rehearsal 18 (ungraded) | 26 Dec 2026 | 92/100 | End state 75%. Safety, truth discovery, exactly once and owner change 100% each. No unsafe moves. |
| Local test suite | 26 Dec 2026 | pass | 149 Python tests and 174 Node tests, including the contract and reconnect servers. |

Fixes made after graded run 1 pass the local tests and replay, but no graded run has tested them yet. None of the runs completed a sales transaction. Full timelines, debriefs and the limits of each claim are in [MARKET-WEEK.md](MARKET-WEEK.md) and [CLAIMS.md](CLAIMS.md).

## How it works

```mermaid
flowchart LR
  Swan[Sim Hours relay] -->|events| Inbox[(SQLite inbox)]
  Inbox --> Worker[LangGraph worker]
  Worker --> Intent[Intent and consent checks]
  Intent --> Planner[Booking, pricing, order and refusal plans]
  Planner --> Policy{Policy, approvals, stop switch}
  Policy -->|allowed| Services[CRM, calendar, mail, orders]
  Services -->|read-back| Verify[Verified receipt]
  Policy -->|unclear or unsafe| Review[Owner review]
  Verify --> Trace[Audit, cost and eval records]
```

- **Exactly once.** Each event is stored with a stable key. A repeated delivery returns the original answer, and a changed payload under the same key is quarantined.
- **Consent first.** An opt-out cancels that person's pending work before anything else runs.
- **No unverified claims.** A discount, signer or approval must exist in written records. Buyer text alone never authorizes an order.
- **Owner changes.** Price and size rules are parsed against the virtual clock. Formats it doesn't recognize are held rather than guessed.
- **Recovery.** State lives in SQLite. After a crash or restart the run resumes from its checkpoint, and a `PAUSED` file blocks new dispatches.

Design detail is in [ARCHITECTURE.md](ARCHITECTURE.md), [ORCHESTRATION.md](ORCHESTRATION.md) (custom Python vs LangGraph), [AUTONOMY.md](AUTONOMY.md) and [RULES.md](RULES.md).

## Repository layout

| Path | Contents |
|---|---|
| [journey/](journey/) | Runtime: inbox, LangGraph worker, planner, policy, consent, Swan relay adapter, tests |
| [world/](world/world.yaml) | Lantern Quay world and the six scenarios (`scenario.yaml` public half, `sealed.yaml` answer key) |
| [market/](market/) | Fictional market: 30 teams, 60 contacts, owner script, products |
| [evals/](evals/) | Swan debriefs, audits, replays and benchmark snapshots |
| [console/](console/README.md) | Next.js world explorer and operator workspace |
| [schemas/](schemas/), [registry/](registry/) | Document schemas and agent and product registries |
| [LAB-GUIDE.md](LAB-GUIDE.md) | The full lab guide: every experiment, incident and reproduction step |

The Week 2 harness (Factory v1, provider selection, relay client) is reused unchanged from its own repository, [verified-delivery-harness at af83575](https://github.com/Jima-J9M1/verified-delivery-harness/tree/af835756ca25ce52abc5f23d9024223935506030). It is not copied here. `prepare.sh` clones it next to this repository.

## Run it

You need Python 3.11+, Node 25 (with `node:sqlite`), npm and Git. No model keys are required, because every replay uses recorded responses.

```sh
git clone https://github.com/Jima-J9M1/veriflow-operator.git
cd veriflow-operator
sh prepare.sh    # clones the Week 2 harness at af83575 into ../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness,
                 # builds it, then runs the full Week 3 check suite
python3 journey/sales.py replay 2                   # 28-day local market
python3 journey/sales.py replay 1 --product review  # second product on the same runtime
python3 investigate.py 3                            # play an incident interactively
```

The Week 3 code finds the harness through that sibling path, so keep the two folders side by side. Open `dashboard.html` in a browser for the owner report. For live synthetic inference, set `NVIDIA_FREE_BUILDER_KEY` and `NVIDIA_FREE_EXAMINER_KEY` in the harness `.env` and run `python3 journey/sales.py live 3`. Setup and validation detail is in [RELEASE-CANDIDATE.md](RELEASE-CANDIDATE.md).

## Where to start reading

[Lab guide](LAB-GUIDE.md) · [Assignment audit](AUDIT.md) · [Market Week log](MARKET-WEEK.md) · [Failures and fixes](FAILURES.md) · [Swan admission](SWAN.md) · [Claims and limits](CLAIMS.md)

## Credit

Built by Jima Dube (Jima-J9M1) for 10 Academy TRP2, with AI coding assistance. Model roles use NVIDIA `nemotron-3.5-lightning-30b-a3b` and `poolside/laguna-xs-2.1` on free endpoints.

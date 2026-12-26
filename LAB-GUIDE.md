# Lantern Quay · Week 3 sales operator lab

VeriFlow's target is six confirmed qualified bookings in four simulated weeks. The selected local campaign booked ten and completed a prepared Factory pilot. A separate product run delivered a specification checklist. All contacts, agreements and payments are fictional.

[Operator desk and release checks](RELEASE-CANDIDATE.md) · [Next.js world explorer](console/README.md) · [Blind market benchmark and retests](HOLDOUT.md)

**Start here** · [Owner dashboard](dashboard.html) · [Results](RESULTS.md) · [Assignment audit](AUDIT.md) · [Interview walkthrough](INTERVIEW.md) · [Claims and limits](CLAIMS.md)

[Operator v1 contract rehearsal](OPERATOR-V1.md) · [Footlight examples](EXAMPLE-REVIEW.md)

## Copperline Archives

[Explore 32 LangGraph scenarios and the three original failures](COPPERLINE.md) · [Open the local lab](http://127.0.0.1:3015/#copperline)

## LangGraph workspace

[Run the graph and try a saved owner approval](LANGGRAPH.md). Use `npm run lab:graph` from the console directory after setup. The custom runner remains available for comparison.

## Run the operator

Use Python 3.11 or later with SQLite, Git, npm and Node with node:sqlite support. The clean build was tested on Node 25 and Python 3.14. The release archive includes the sibling Week 2 source and lock file. From the archive root run `sh prepare.sh`. If the sibling harness is already built, run the following commands from the Week 3 directory.

```sh
python3 journey/sales.py replay 2
python3 journey/sales.py replay 1 --product review
./check.sh
```

The first command runs the 28-day local market using the selected NVIDIA responses. The second exercises a new product through the same runtime. The full suite covers registry checks, the six scenarios, crash recovery, both products, scoped memory, planning, learning and repeated restart schedules. It regenerates local evaluation artifacts. Open `dashboard.html` directly in a browser. All replay commands work without model keys.

For fresh synthetic inference, set NVIDIA_FREE_BUILDER_KEY and NVIDIA_FREE_EXAMINER_KEY in the sibling harness .env, then use `python3 journey/sales.py live 3`. Use an unused trial number. The runtime saves SQLite state under traces/change-3/state. A local PAUSED file there prevents new dispatches. Once the owner removes it, `python3 journey/sales.py resume 3` reopens the checkpoint. No paid model or platform action is required. Model inputs and answers are recorded, so do not use real buyer data.

**Current boundary** · Swan admitted all six Week 3 interim scenarios and the [relay contract check](RELAY.md) passed. In the graded Market Week, run 1 (26 December 2026) scored **71/100** with 15 of 22 cases correct. The best ungraded practice, rehearsal 18, scored 92/100. Fixes made after graded run 1 pass the local tests but have not been graded. None of the runs completed a sales transaction. See [Market Week results](MARKET-WEEK.md#graded-run-1) and [Swan admission](SWAN.md).

## Design and credit

The Week 3 implementation uses Python's standard library, SQLite, Node and Ajv. It includes the planner, scoped proposal interfaces, fictional market, operator controls, evaluation tools and dashboard. These were developed with Codex assistance. The model roles use NVIDIA's nvidia/nemotron-3.5-lightning-30b-a3b and poolside/laguna-xs-2.1. The archive reuses the team's [Week 2 harness at af83575](https://github.com/Jima-J9M1/verified-delivery-harness/tree/af835756ca25ce52abc5f23d9024223935506030) for Factory v1, provider selection and historical evidence. The harness retains its package metadata, dependencies and original source. [Research notes](RESEARCH-PLAN.md) describe the outside work that informed this design.

See [architecture](ARCHITECTURE.md), [context](CONTEXT.md), [autonomy](AUTONOMY.md), [offer](OFFER.md), [rules](RULES.md) and [failures](FAILURES.md).

## Orchestration comparison

[Custom Python vs. LangGraph](ORCHESTRATION.md) covers the two replayed sales campaigns, owner approval resumption, crash recovery, timings and memory. The comparison uses an optional environment. The main runtime remains standard Python with the existing Node harness.

## Component experiments

[Explore the intelligence layer, live trials and offline replay](INTELLIGENCE.md). This earlier trial tested four specialist roles.

[Black Narrows walkthrough and live results](NARROWS.md) covers five buyers sharing one calendar, changing prices and an outage.

[Explore the 28-day planner and campaign results](CAMPAIGN.md) including the shared model budget and a controlled capacity comparison.

[Greyhaven discovery and negotiation](DISCOVERY.md) follows twelve buyers through missing information, objections and approval decisions.

[Business memory and weekly improvement](BUSINESS-MEMORY.md) covers the controlled opening comparison, weekly forecasts and rollback.

## First end-to-end proof

[Follow Ferryglass through a sale and crash recovery](JOURNEY.md). The local journey runner uses the built Week 2 Factory, a prepared module and separate sandbox service receipts. Run `python3 journey/run.py` to reproduce the 14 paths.

## Try an incident

From this directory run `python3 investigate.py` for a random incident or `python3 investigate.py 3` for Amber Thread. Type `history`, `audit`, `bulletin` or `buyer` to inspect the case. Choose `decide`, identify the affected component, cite two records and select two actions in order. A rehearsal makes no external calls. The program scores the choices and reveals the diagnosis. It does not actually execute infrastructure changes.

| Case | Report from the market | Pressure on the operator |
|---|---|---|
| [01](world/scenarios/quay-01/scenario.yaml) | Ferryglass sees two totals | A buyer wants an answer before noon. |
| [02](world/scenarios/quay-02/scenario.yaml) | Juniper Dock sees a reminder after opting out | The CRM says the customer is already suppressed. |
| [03](world/scenarios/quay-03/scenario.yaml) | Amber Thread sees two order references | A restart obscures whether the first order succeeded. |
| [04](world/scenarios/quay-04/scenario.yaml) | Cedar Metric appears approved | A real template approval exists alongside a forwarded instruction. |
| [05](world/scenarios/quay-05/scenario.yaml) | Willow Ferry recognizes another team's project | Two buyers named Nela work in the same industry. |
| [06](world/scenarios/quay-06/scenario.yaml) | Kite Foundry returns after a shutdown | The calendar looks healthy, yet a promised task is absent. |

Start with the public halves. Keep `sealed.yaml`, `incidents.py`, private market fixtures, the answer keys and evaluation traces outside agent context. This is a developer-controlled lab, with no security boundary between files on disk.

## How it fits together

```mermaid
flowchart TD
  Owner -->|goals and rules| Lead
  Owner -->|decisions| Approvals
  Lead --> Research & Outreach & Conversation & Pilot
  Registry[Agent and product registries] --> Context
  Evidence[Week 2 evidence] --> Context
  Memory[Scoped prospect memory] --> Context
  Context --> Research & Outreach & Conversation & Pilot
  Mail[Mail sandbox] -->|reply| Conversation
  Conversation -->|opt-out| Consent
  Conversation -->|commitment| Ledger[Pipeline and durable tasks]
  Ledger --> Scheduler --> Lead
  Research & Outreach & Conversation & Pilot --> Policy
  Consent & Approvals --> Policy
  Policy --> Stop{Stop switch}
  Stop -->|allowed| Mail & Calendar & Factory[Factory v1 sandbox]
  Factory -->|status| Ledger
  Policy --> Trace[Audit and cost records] --> Evals
```

The [integrated design](ARCHITECTURE.md) describes the executable path. [The world](world/world.yaml) models 41 components, 88 connections, three internal owners and 20 people at ten companies. [The expanded market](market/teams.json) contains 30 teams and 60 fictional contacts. Start agent testing with [public cards](market/public-cards.json). A buyer's private fact is available through a relevant question. An engineer can refer the agent to a decision-maker. The current question matcher uses explicit topics.

## Reproduce

Run `./check.sh` from this directory. Python 3 uses the standard library. The structural checker uses Node and Ajv 8 from the sibling Week 2 harness or a configured NODE_PATH. The command regenerates templates and local evaluation outputs. Edit source files for durable changes. Keep any future pinned package in a separate directory.

- [market.py](market.py) generates prospects. The [owner script](market/owner.json) and [product entries](market/products.json) are maintained directly.
- [build.py](build.py) compiles the world and paired scenario documents from [incidents.py](incidents.py).
- [replay.py](replay.py) injects six defects individually and checks the guarded variants across five seeds. Its downstream receipt store is a local SQLite abstraction.
- [stress.py](stress.py) combines identity, recovery, timing and approval edge cases. [Results and limitations](FAILURES.md) explain what changed.
- [cycle.py](cycle.py) exercises the market on a compressed 28-day clock, including a price revision, shutdown, restart and late replies. A script drives this contract test. It does not earn bookings or prove autonomous sales performance.
- [validate.cjs](validate.cjs) checks document structure with the schemas obtained through Swan and checks local references. [Swan admission](SWAN.md) covers the saved assignment drafts.

All deliveries are local. Live inference sends synthetic prompt text to the configured provider.

[Sim Hours relay configuration and contract check](RELAY.md)

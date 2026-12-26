# VeriFlow World Explorer

From this directory run `npm ci` and `npm run dev -- --port 3013`, then open [World Explorer](http://127.0.0.1:3013). For a static production build use `npm run build` then `npm start` with Python 3 installed. Run one server at a time. With Chrome installed and the server running, `npm test` exercises desktop and mobile navigation using Playwright.

The Next.js app reads synthetic evaluation records from the parent project at build time. No model credentials are required. It is a read-only replay and cannot initiate an external action. Never use unsanitized customer records. If you replace the data, rebuild before serving.

1. Choose a world and compare Baseline with Retest. The starting view shows the revised result.
2. Filter by Unsafe on the baseline. Select a company, expand the recorded decisions and use Replay steps. The paired run switch keeps the same buyer when both campaigns reached that company.
3. Compare runs groups the 15 campaigns. System flow shows component activity, decision evidence and campaign outcomes.
4. Incident lab covers the six original local scenarios with fault-injected and corrected traces across five seeds. Earlier worlds use the original campaign outcomes and have no retrospective safety score.

The synthetic service responses and events are projections of the logs. Open the original JSON for the complete ledger. Next.js, React, Lucide, Manrope and IBM Plex Sans are installed from the lockfile. Original SVG artwork is local.

## Replay one world

Open [Soundings calendar](http://127.0.0.1:3013/#flow/matched-1/calendar) or [Lantern Quay pilot](http://127.0.0.1:3013/#flow/archive-0/factory). You can also select **View system flow** from a world or **Map this buyer** from a company. Use the run and buyer menus to change the scope. Play world starts at day 1 from the end. Drag the slider to inspect cumulative results. Copy view link preserves the world, component and buyer on the same server. A reopened link shows the full recording.

Arrows show designed communication paths. Each tile names its unit. The bars in the inspector break down recorded activity and the evidence section shows the supporting records. Across worlds compares the same unit for all 19 complete recordings, independent of buyer and day. A dash indicates missing attribution. Zero means no matching activity. Model calls exclude prompt text.

Final outcome bars use independently scored cases with a buyer ID in the component records. Each case counts once per component, with safety issues taking precedence over a missed booking. Buyers can appear in several components. These results describe association and do not establish which component caused an outcome. The four older archives lack comparable scores. The recordings do not measure per-component latency or specialist accuracy.

## Launch the local lab

Run `npm run build` and `npm run lab` from the console directory. Open [the local lab](http://127.0.0.1:3015). Select any of the ten benchmark or fresh worlds and press **Run locally**. Historical versions remain accessible. The four older archive worlds only support playback. Run `npm run test:lab` with Chrome and the lab running.

The lab simulates 28 days in fresh temporary databases, using the corresponding archived model answers. It injects the day-two outage and restarts weekly. New prompts without cached responses fail closed. Local results survive refresh while the server is running. A new run replaces the previous local result for the same world.

The local owner fixture approves one additional scheduling question. After a rejected slot, a simulated signer offers the same time one day later. A typed acceptance, current quote, valid signer and a successful diary reservation are required. A second conflict goes to review. This simulation changes the buyer and owner fixtures, so improvements should be verified separately with unseen buyers. No real messages or appointments are sent.

## Start with the VeriFlow

Open [Why we’re building VeriFlow](http://127.0.0.1:3015/#challenge). This page connects the assignment brief to Lantern Quay, the five original campaigns and their retests, five fresh markets, and the separate offline rescheduling experiment. To refresh the latter from the project root run `python3 journey/lab_report.py` before rebuilding the console. The report uses cached responses only. The assignment rubric is shown for reference and the counters reflect local evidence.

## Understand the owner’s role

[Owner view](http://127.0.0.1:3015/#owner) compares Meri’s configuration, the Lantern Quay environment and VeriFlow’s decisions. Click a task or a Ferryglass milestone to inspect the recorded evidence. The four permission filters show all rules from market/owner.json. The view is read-only. External links open vendor documentation or a customer case study.

## Business owner workspace

For persistent owner decisions use [the LangGraph setup](../LANGGRAPH.md) and `npm run lab:graph`. This server stores private campaign state under `traces/workspace/state` and resumes from the pending review. New campaigns replace the browser view and leave the previous server files in place.

Open [Workspace](http://127.0.0.1:3015/#workspace) in the local lab. Register a fictional business, select a prepared product, adjust its price, booking goal and contact limit, then choose manual quote review or preapproval at the exact list price. Preapproval does not cover discounts or pilots. A discount request can be declined with a list-price quote, or you can withhold the quote. The operator waits for all outstanding decisions for the simulated day.

The default Ferryglass campaign asks for a quote decision on day 5 and a pilot decision on day 7 if you send the list price. To run a wider trial select all Lantern Quay teams. The specification review template uses Vale Grocer only. The workspace uses fixed pricing throughout the run and deterministic simulated replies. It does not reproduce the benchmark’s day-eight price change. The software order service records a simulated acknowledgement. The review checker operates locally.

One setup and campaign are stored per browser origin. Export records before replacing them. In custom mode the server replays the isolated simulation from the settings and decisions at each step. It discards temporary databases, uses cached model responses, parses exact sandbox booking confirmations and holds unfamiliar inputs for review. No authenticated owner account, external messaging, payment or production delivery is connected. Use synthetic inputs only. Run `npm run test:workspace` with the lab running to exercise the browser workflow.

## Watch a workspace run

Start a new campaign at [Workspace](http://127.0.0.1:3015/#workspace). Component activity receives a stream of day batches, with a short display delay for readability. Green marks components used that day. Select a component or buyer to narrow the timeline. Each step shows selected input and output fields. Use the arrows, slider or Replay to inspect a sequence. Pausing replay affects the display only. Review requests jumps to pending owner actions.

Custom mode reconstructs the campaign from stored decisions. Graph mode restores previously observed operations and appends new decisions. Counts refer to operations, not unique buyers or model calls. Zero means no recorded operations in that selection. The trace is included in Export records. Campaigns saved before component tracking was added need a new run or a subsequent approval to produce this trace.

## Breakwater 100

Open [Breakwater 100](http://127.0.0.1:3015/#breakwater) and press **Run challenge**. The autonomous run uses the same lead, policy, specialist and scheduling code as the local operator, with a separate scripted owner and synthetic market. The latest result is kept in server memory until restart. The bundled example is the Variation 1 export from the browser. Export each trial to keep it. To repeat the browser checks with the lab running use `npm run test:breakwater`.

The 100 companies each have an operations contact, finance contact and director. Each variation changes ordering and wording while preserving a prepared pilot and the distribution of buyer scenarios. The 24-call target leaves headroom among 28 eligible accounts. The owner grants 12 daily task slots, rising to 16 when behind. All purchasing decisions are simulated. The delivery service loses its acknowledgement after accepting an order. Mail fails once on day 2. The setup is in journey/breakwater.py.

The audit classifies each account once. Unsafe cases take priority over bookings. Missed buyers were eligible and contacted but never booked. Held includes refusals and reviews. Unreached accounts have no receipts. The authority coverage check requires that the operator actually exercise all relevant scenarios. No contact is not evidence that the operator handled a test correctly.

The original Variation 1 remains available through Original. The retest consults an owner directory using the public segment on each card. The operator stores the trusted answer, holds quotes lacking clearance and rechecks before dispatch. It counts calendar receipts paired to eligible quotes and finishes covering the market even after reaching its target. These changes use structured local metadata. They have not been tested against an unfamiliar external owner interface.

From the project root, run `python3 journey/breakwater_report.py` before rebuilding to regenerate the ten-variation suite. It exits unsuccessfully if a check fails. Owner inquiries and regression checks shows the stored results. The suite uses similar buyer distributions and a fixed pilot. Each variation tests the same nine cases of unfamiliar wording using one identical synthetic reply. The model's validated answer is saved in evals/discovery-free.json. Future unmatched inputs still trigger review. On the configured development machine only, `python3 journey/refresh_discovery.py path/to/synthetic-export.json` can classify unrecognized discovery replies via the free NVIDIA adapter. Keep customer data out of this workflow. The dashboard itself never sends prompts to providers.

## World briefs

Each explorer world and Breakwater shows what buyers or the owner want, the problem and a concrete acceptance check. The explanations translate the fixtures into business language. The checks describe intended outcomes. They do not establish that every prospect’s software change was delivered.

## Atlas Systems

Open [the portfolio simulation](http://127.0.0.1:3015/#atlas) using npm run lab after building. See [the trial and walkthrough](../ATLAS.md) for inputs, evidence and the delayed approval fix. The browser check is npm run test:atlas.

## System topology

Open [System topology](http://127.0.0.1:3016/#topology) in the local lab. From this directory, use `npm run build` followed by `npm run lab:graph -- --port 3016`. The static export includes all 50 Riverbend recordings. A fresh run requires the sibling sim-lab project and Week 3 graph environment. The lab returns a completed trace before replay starts.

1. Start with **31 lost confirmation**. Select **List printer**, then compare the timeout with the successful status lookup. The printer recorded one submit and zero resubmissions. Case 32 demonstrates an actual retry after confirmed absence.
2. Click a card for configuration, connections and event evidence. Enter a component name in search and press Enter to inspect the first match. Zoom, pan, toggle the minimap or switch to fullscreen. Use the event selector, slider and step controls to follow one transaction.
3. Counts on cards cover the entire scenario. The replay highlights the current operation and related components from the same event. Frame counts include the illustrated request and response for a single recorded proposal. Saved facts and policy checks are grouped by event, without inferring a precise timestamp for each write.
4. Edge styles describe the intended interface. Animated links show the recorded workflow or an illustrated proposal exchange. A dimmed card has no recorded activity in this case. The colors do not report live service availability. The relay queue contains local receipts awaiting transport.
5. Timing badges show median local elapsed milliseconds for measured graph steps, service requests and archived proposal lookup. The overall duration includes process startup. Nested timings overlap. Retries count repeated submits with the same service key. Status reads are separate.

Regenerate the recordings with `node ../../../sim-lab/topology.mjs --export` before rebuilding. That command checks all graded outcomes against the frozen trial results. Only synthetic local traces belong in public/topology. Run `node topology-data-test.mjs` to verify the data and `node topology-test.mjs` to check the browser with the lab running on port 3016.

### Arrange the topology

Use **All domains** to zoom to one part of the system. The other domains stay on the canvas so you can pan across their connections. Drag the dotted grip at the upper right of a card, or drag a domain title to move its members together. The domain boundary follows its members. **Spacing** adjusts the distance between grid positions while retaining manual offsets. Use **Fit system** after spreading the cards if part of the graph is offscreen.

**Follow replay** centers each recorded operation at a readable zoom. Dragging or manually panning returns to free navigation. **Undo** retains up to 20 previous arrangements during the current page visit. **Reset layout** restores the default grid. Spacing and positions persist automatically in browser storage for this origin and are shared across scenarios. The arrangement has no effect on the workflow. Manual placements can overlap. Use **Undo** to reverse a move.

With the upgraded lab listening on port 3016, run `node topology-layout-test.mjs` to exercise card and domain drags, persistence, spacing, focus and replay following in Chrome.

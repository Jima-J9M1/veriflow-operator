#!/bin/sh
set -eu
cd "$(dirname "$0")"
python3 market.py
python3 build.py
python3 replay.py
python3 stress.py
python3 cycle.py
python3 investigate.py --check
NODE_PATH="${NODE_PATH:-../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/node_modules}" node validate.cjs
python3 journey/run.py
python3 journey/test_agents.py
python3 journey/replay_models.py
python3 journey/narrows.py replay 2
python3 journey/test_planner.py
python3 journey/campaign.py offline
python3 journey/campaign.py replay 2
python3 journey/compare_capacity.py
python3 journey/test_discovery.py
python3 journey/exchange.py replay 3
python3 journey/test_memory.py
python3 journey/learning.py replay 1
python3 journey/rollout.py replay 1
python3 journey/snapshots.py
python3 journey/registry.py
python3 journey/test_runtime.py
python3 journey/test_concurrency.py
python3 journey/sales.py replay 2
python3 journey/sales.py replay 1 --product review
python3 journey/report.py
python3 journey/assurance.py
python3 journey/recovery.py
python3 journey/test_holdout.py
python3 journey/verify_holdout.py
python3 journey/test_scheduling.py
python3 journey/test_workspace.py
python3 journey/test_breakwater.py
python3 journey/breakwater_report.py
python3 journey/test_atlas.py
python3 journey/test_swan_operator.py

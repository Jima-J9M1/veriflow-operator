#!/bin/sh
# Set up the Week 2 harness this project reuses, then run the full Week 3 check suite.
# The harness lives in its own repository. It is cloned at the pinned commit into the
# sibling folder the Week 3 code expects:
#   ../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness
set -eu
cd "$(dirname "$0")"
REV=af835756ca25ce52abc5f23d9024223935506030
HARNESS=../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness
if [ ! -d "$HARNESS/.git" ]; then
  git clone https://github.com/Jima-J9M1/verified-delivery-harness.git "$HARNESS"
fi
git -C "$HARNESS" checkout --quiet "$REV"
(cd "$HARNESS" && npm ci --ignore-scripts --no-audit --no-fund && npm run build)
./check.sh

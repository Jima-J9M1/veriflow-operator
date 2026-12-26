#!/bin/sh
# A local rehearsal only. The user starts the actual run separately in Sim Hours.
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" = Darwin ]; then
  if ! pmset -g batt | grep -q 'AC Power'; then
    echo 'Connect AC power before starting a timed rehearsal.' >&2
    exit 1
  fi
  echo 'Keep the lid open and the network connected. Explicit sleep overrides idle prevention.'
  exec caffeinate -i -s node journey/swan_relay.mjs --practice-market
fi
exec node journey/swan_relay.mjs --practice-market

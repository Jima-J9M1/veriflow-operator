# Practice listener on a Linux host

The service runs the practice profile only. It does not start a run. Use a single listener. Stop the Mac listener before connecting from a second machine.

1. Use a dedicated, unprivileged veriflow account and group. Install Node with node:sqlite support at /usr/bin/node and Python 3.11 or later. The local tests used Node 25. Keep the two sibling project directories under /opt/veriflow with their original names. Use the Week 2 harness sources and package lock, plus the Week 3 journey directory including its SQL files. Exclude local .env files, state, recorded conversations and virtual environments.
2. In the Week 2 harness directory, run npm ci and npm run build. In the Week 3 directory, run python3 -m venv .venv-graph followed by .venv-graph/bin/python -m pip install -r journey/orchestration/requirements.txt.
3. Create traces/swan/state with mode 0700, owned by veriflow. Place the relay configuration in the Week 3 .env file owned by veriflow with mode 0600. Supply SWAN_RELAY_URL and SWAN_RELAY_KEY through a secure transfer. No inbound public port is required. Allow outbound HTTPS and DNS.
4. Validate the unit with systemd-analyze verify deployment/veriflow-practice.service. Install it under /etc/systemd/system, reload systemd and start veriflow-practice.service. Check the journal for relay connection, then run Check health and Check contract before ungraded practice.
5. Monitor the run remotely and verify stopped state and receipts in the debrief. Stop the service after practice. A Python worker restart can reuse local state. A Node restart loses the in-memory world token. A process restart alone cannot establish that an open session resumed. Verify credentials and reconcile existing effects before further writes.

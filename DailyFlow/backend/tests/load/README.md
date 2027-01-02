# DailyFlow offline load tests

Run `python backend/tests/load/run_load_test.py` from the repository root. This overwrites the JSON and two plots in `results/`. The default runner uses Flask's in-process WSGI client, eight executor threads and a closed loop of virtual users. It blocks socket connections, skips dotenv, initializes no Firebase client and replaces notification delivery. Matplotlib is needed for charts.

The data set has 135 members, 10 member accounts with lead assignments and 5 admins. Each phase starts all its users together. The spike and stress phases reuse workflow state and data, draining outstanding requests before adding users. Above 150 users, additional sessions share accounts. Delays of 200–550 ms accelerate activity. The 20-second peak is a short sample. Logs and the global IP limiter are disabled in Flask testing mode.

The JSON reports end-to-end latency including executor queueing, nearest-rank percentiles, process CPU as a percentage of one core, Windows working set in MiB (peak RSS on Unix), and aggregate cache hits divided by all lookups. Status 409 counts as an error in the totals. The endpoint counters identify business conflicts. Timeout counts use 20 seconds elapsed or status 408/504. The store counts documents returned, one minimum read for empty queries, point reads including misses and committed document writes. These counts exclude indexes, Auth RPCs, network delays and real billing. Cache comparisons clear every cache before each cold request and retain them for the next ten warm requests. Both passes assert successful responses and compare the data.

## Fifteen-minute staging soak

Use two PowerShell terminals on an isolated staging machine with Locust available in a dedicated environment. Leave production credentials and external integrations disconnected. Start the optional synthetic listener in the first terminal.

```powershell
python backend/tests/load/run_load_test.py --serve
```

Run the single-process Locust client in the second terminal. It verifies the loopback address and fixture marker before sending synthetic requests, disables redirects and uses 2–6 seconds of think time.

```powershell
locust -f backend/tests/load/locustfile.py --headless -u 150 -r 10 -t 15m --host http://127.0.0.1:8765 --csv backend/tests/load/results/soak
```

Stop the listener with Ctrl+C. This optional soak exercises loopback HTTP with the synthetic store. Use a separate staging environment with emulators and production-equivalent worker limits to measure deployment capacity. Never point the synthetic client at a real tenant.

"""Local Flask WSGI load test. No TCP, Firebase, Google, mail or external clients."""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import mean, median
from threading import Barrier, local
from time import perf_counter, process_time
from heapq import heappop, heappush
from queue import Queue, Empty
import ctypes
import json
import math
import os
import random
import sys
import tempfile

from fixture import build
from workflow import actor, journey, DAY
from app.services.cache import cache_metrics, clear_all_caches

RESULTS = Path(__file__).resolve().parent / "results"
WORKERS = 8
SCENARIOS = {
    "A Baseline": [(10, 5)], "B Normal": [(50, 6)], "C Medium": [(100, 7)],
    "D Peak": [(150, 20)], "E Spike": [(10, 2), (150, 6)],
    "F Stress": [(150, 5), (200, 5), (250, 5), (300, 5)],
}


def memory_mb():
    if os.name == "nt":
        size = ctypes.c_size_t
        class Counters(ctypes.Structure):
            _fields_ = [("cb", ctypes.c_uint32), ("faults", ctypes.c_uint32),
                        ("peak", size), ("rss", size), ("other", size * 6)]
        counters = Counters()
        counters.cb = ctypes.sizeof(counters)
        if ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.c_void_p(-1), ctypes.byref(counters), counters.cb):
            return round(counters.rss / 1048576, 2)
        return None
    import resource
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1048576 if sys.platform == "darwin" else 1024), 2)


class Server:
    def __init__(self):
        self.app, self.db = build()
        self.local = local()

    def request(self, index, method, path, body=None):
        if not hasattr(self.local, "client"):
            self.local.client = self.app.test_client()
        stats = self.db.begin()
        response = self.local.client.open("/api" + path, method=method, json=body,
            headers={"Authorization": f"Bearer u{index}"})
        data = response.get_json(silent=True) or {}
        response.close()
        return response.status_code, data, stats, response.headers["X-Fixture-Route"]

    def instrument(self):
        from flask import request
        @self.app.after_request
        def label(response):
            response.headers["X-Fixture-Route"] = str(request.url_rule)
            return response
        return self


def counts(before):
    delta = {}
    for name, metrics in cache_metrics().items():
        hits, misses = (metrics[k] - before[name][k] for k in ("hits", "misses"))
        if hits + misses:
            delta[name] = dict(hits=hits, misses=misses, hit_pct=round(100 * hits / (hits + misses), 2))
    return delta


def timing(values):
    ordered = sorted(values)
    result = dict(avg=mean(values), median=median(values))
    for p in (90, 95, 99):
        result[f"p{p}"] = ordered[math.ceil(len(values) * p / 100) - 1]
    return {key: round(val, 3) for key, val in result.items()}


def benchmark():
    server = Server().instrument()
    rows = []
    for index, path in [(0, "/dashboard/member"), (0, "/teams"), (145, "/dashboard/manager"),
                        (145, "/members"), (145, "/accounting"), (145, "/dashboard/reports")]:
        values = {}
        for mode in ("cold", "warm"):
            samples, reads = [], []
            for _ in range(10):
                if mode == "cold":
                    clear_all_caches()
                start = perf_counter()
                status, data, stats, _ = server.request(index, "GET", path)
                samples.append(1000 * (perf_counter() - start))
                assert status == 200
                reads.append(stats["reads"])
                if mode == "cold":
                    baseline = data
                else:
                    assert baseline == data
            values[mode] = dict(reads=sum(reads), reads_per_call=reads, ms=timing(samples))
        rows.append(dict(path=path, **values))
    return rows


def consistency():
    server = Server().instrument()
    db = server.db
    n = 8

    def race(method, path, body, collection, key):
        # Force all eight snapshots to observe the same pre-write version.
        from fake_store import Reference
        from unittest.mock import patch
        barrier = Barrier(n)
        original = Reference.get
        def synchronize(ref):
            snap = original(ref)
            if (ref.name, ref.id) == (collection, key):
                barrier.wait(timeout=15)
            return snap

        with patch.object(Reference, "get", synchronize), ThreadPoolExecutor(n) as pool:
            results = list(pool.map(lambda _: server.request(145, method, path, body), range(n)))
        statuses = Counter(r[0] for r in results)
        assert statuses == {200: 1, 409: n - 1}, statuses
        return dict(statuses=dict(statuses), writes=sum(r[2]["writes"] for r in results))

    body = dict(date=DAY, requestId="a" * 32, amount="42.50")
    path = "/accounting/inv-145/payment"
    payment = race("POST", path, body, "accounting", "inv-145")
    payment["replay"] = server.request(145, "POST", path, body)[0]
    paid = db.collection("accounting").document("inv-145").get().get("payments")
    payment["persisted"] = len(paid)
    assert len(paid) == 1 and paid[0]["amount"] == 4250 and payment["replay"] == 200
    mark = race("PUT", "/attendance/" + DAY, dict(version=0, changes={"u0": "Present"}),
                "attendance", DAY)
    day = db.collection("attendance").document(DAY).get().to_dict()
    assert day["version"] == 1 and day["marks"] == {"u0": "Present"}
    mark["version"] = day["version"]
    return dict(payment=payment, attendance=mark)


def stage(server, pool, users, seconds, flows, steps):
    by_route, latencies = defaultdict(Counter), []
    before = cache_metrics()
    start_cpu, start, rss = process_time(), perf_counter(), memory_mb()
    stop = start + seconds

    rng = random.Random(112)
    waiting = [(start, i) for i in range(users)]
    completed = Queue()
    active = 0

    def dispatch(i):
        method, path, body = steps[i]
        t = perf_counter()
        future = pool.submit(server.request, actor(i), method, path, body)
        future.add_done_callback(lambda f: completed.put((i, method, perf_counter() - t, f)))

    while active or waiting:
        now = perf_counter()
        if now >= stop:
            waiting.clear()
            if not active:
                break
        while waiting and waiting[0][0] <= now:
            dispatch(heappop(waiting)[1])
            active += 1
        try:
            i, method, duration, future = completed.get(timeout=max(0, waiting[0][0] - now) if waiting else None)
        except Empty:
            continue
        active -= 1
        status, data, stats, route = future.result()
        ms = 1000 * duration
        latencies.append(ms)
        row = by_route[method + " " + route]
        row["reads"] += stats["reads"]
        row["writes"] += stats["writes"]
        row["requests"] += 1
        row[str(status)] += 1
        row["errors"] += int(status >= 400)
        row["timeouts"] += int(ms >= 20000 or status in (408, 504))
        if route.endswith("/decision") and status == 200:
            row[steps[i][2]["status"]] += 1
        steps[i] = flows[i].send(data)
        heappush(waiting, (perf_counter() + rng.uniform(.20, .55), i))
    elapsed = perf_counter() - start
    cpu = process_time() - start_cpu
    total = sum(by_route.values(), Counter())
    hit = counts(before)
    hits = sum(r["hits"] for r in hit.values())
    attempts = hits + sum(r["misses"] for r in hit.values())
    return dict(users=users, seconds=round(elapsed, 3), requests=len(latencies),
        rps=round(len(latencies) / elapsed, 2), ms=timing(latencies), errors=total["errors"],
        error_pct=round(100 * total["errors"] / len(latencies), 3), conflicts=total["409"],
        timeouts=total["timeouts"], cpu_one_core_pct=round(cpu * 100 / elapsed, 2),
        memory_start_mib=rss, memory_end_mib=memory_mb(), reads=total["reads"], writes=total["writes"],
        cache_hit_pct=round(100 * hits / attempts, 2) if attempts else None,
        cache=hit, endpoints=dict(by_route))


def scenarios():
    results = []
    for name, phases in SCENARIOS.items():
        server = Server().instrument()
        flows = [journey(actor(i)) for i in range(max(n for n, _ in phases))]
        steps = [next(f) for f in flows]
        with ThreadPoolExecutor(WORKERS) as pool:
            for n, duration in phases:
                result = stage(server, pool, n, duration, flows, steps)
                result["scenario"] = name
                print(name, n, result["rps"], "rps", result["errors"], "errors", flush=True)
                results.append(result)
    return results


def charts(rows):
    with tempfile.TemporaryDirectory(dir=RESULTS) as directory:
        os.environ["MPLCONFIGDIR"] = directory
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        labels = [f"{r['scenario'][0]}\n{r['users']}" for r in rows]
        for filename, panels in [
            ("response_times", [("Latency (ms)", ["median", "p90", "p95", "p99"])]),
            ("cpu_memory_throughput", [("CPU (% of one core)", ["cpu_one_core_pct"]),
                 ("Memory (MiB)", ["memory_end_mib"]), ("Requests / second", ["rps"])])]:
            fig, axes = plt.subplots(len(panels), 1, figsize=(10, 5 + len(panels)), sharex=True, squeeze=False)
            for i, (label, keys) in enumerate(panels):
                ax = axes[i][0]
                for j, key in enumerate(keys):
                    ax.plot(labels, [r["ms"][key] if key in r["ms"] else r[key] for r in rows],
                            marker="o", color=["#166d79","#505caa","#d86e2d","#932c58"][i+j], label=key)
                ax.set_ylabel(label)
                ax.grid(axis="y", alpha=.25)
                ax.set_ylim(bottom=0)
                if len(keys) > 1:
                    ax.legend()
            ax.set_xlabel("Scenario and virtual users")
            fig.suptitle("DailyFlow  |  Local Flask + synthetic Firestore  |  8 threads")
            fig.tight_layout()
            fig.savefig(RESULTS / (filename + ".png"), dpi=150)
            plt.close(fig)


def main():
    if not __debug__:
        raise RuntimeError("Assertions required")
    if "--serve" in sys.argv:
        server = Server()
        server.app.add_url_rule("/__synthetic__", "marker", lambda: "dailyflow-fake-v1")
        server.app.run(host="127.0.0.1", port=8765, debug=False, use_reloader=False, load_dotenv=False)
        return
    RESULTS.mkdir(exist_ok=True)
    report = dict(date=DAY, environment="Local in-process Flask WSGI, TESTING, FakeAuth + FakeFirestore, no sockets",
        workers=WORKERS, profiles=dict(members=135, leads=10, admins=5),
        notes=["Uniform 200–550 ms think time. Stages drain in-flight requests. Identities reused above 150.",
               "Latency includes queue and client time. Timeouts count >=20s or HTTP 408/504.",
               "All HTTP >=400 count as errors including conflicts. No automatic retries.",
               "Document operations, one minimum read per query. No indexes, remote latency or quota enforcement.",
               "CPU process time / wall, includes client. Windows working set or Unix peak RSS. Cache deltas.",
               "Cold clears before each of 10 requests. Warm repeats that endpoint 10 times."],
        consistency=consistency(), benchmark=benchmark(), stages=scenarios())
    (RESULTS / "load_test_results.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    charts(report["stages"])


if __name__ == "__main__":
    main()

"""Locust against an isolated loopback copy of the synthetic fixture only."""
import itertools
from pathlib import Path
import sys
from urllib.parse import urlsplit

from locust import HttpUser, between, task

sys.path.insert(0, str(Path(__file__).resolve().parent))
from workflow import actor, journey

sequence = itertools.count()


class DailyFlowUser(HttpUser):
    host = "http://127.0.0.1:8765"
    wait_time = between(2, 6)

    def on_start(self):
        target = urlsplit(self.host)
        if target.geturl() != "http://127.0.0.1:8765" or target.hostname != "127.0.0.1":
            raise RuntimeError("Synthetic loopback fixture required")
        self.client.trust_env = False
        check = self.client.get("/__synthetic__", timeout=5, allow_redirects=False)
        if check.status_code != 200 or check.text != "dailyflow-fake-v1":
            raise RuntimeError("Missing synthetic fixture marker")
        index = actor(next(sequence))
        self.client.headers["Authorization"] = f"Bearer u{index}"
        self.flow = journey(index)
        self.step = next(self.flow)

    @task
    def advance(self):
        method, path, body = self.step
        name = path.split("?")[0]
        for prefix in ("/requests/", "/accounting/inv-", "/tasks/t", "/projects/"):
            if name.startswith(prefix):
                name = prefix + ":id/" + ("documents" if prefix == "/projects/" else name.split("/")[-1])
        with self.client.request(method, "/api" + path, name=name, json=body,
                                 timeout=20, allow_redirects=False, catch_response=True) as response:
            if not 200 <= response.status_code < 300:
                response.failure(f"HTTP {response.status_code}")
            data = response.json() if "application/json" in response.headers.get("Content-Type", "") else {}
        self.step = self.flow.send(data)

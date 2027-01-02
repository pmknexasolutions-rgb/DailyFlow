"""Bounded, thread-safe in-memory TTL caches tuned for Render Free (512 MB RAM).

Each cache stores deep snapshots of read-mostly Firestore data and isolates entries
by client instance ID so unit tests swapping fake Firestore/Auth clients never see
stale cross-test entries. Write paths MUST always read fresh Firestore snapshots when
enforcing optimistic concurrency (last_update_time / version).
"""

from __future__ import annotations

import copy
import os
import time
from collections import OrderedDict
from threading import RLock
from typing import Any


# Without a shared invalidation channel another process can serve stale data.
_LOCAL_ONLY = os.getenv("WEB_CONCURRENCY", "1") == "1"


class TTLCache:
    """Thread-safe bounded LRU+TTL cache with hit/miss/eviction metrics."""

    def __init__(self, name: str, default_ttl: float = 30.0, max_size: int = 256) -> None:
        self.name = name
        self.default_ttl = float(default_ttl)
        self.max_size = int(max_size)
        self._lock = RLock()
        self._store: OrderedDict[str, tuple[float, Any]] = OrderedDict()
        self._generation = 0
        self._hits = 0
        self._misses = 0
        self._evictions = 0

    @property
    def generation(self):
        """Capture before loading. A racing invalidation must win over a late fill."""
        with self._lock:
            return self._generation

    def get(self, key: str) -> Any | None:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self._misses += 1
                return None
            expires_at, value = entry
            if now >= expires_at:
                self._store.pop(key, None)
                self._misses += 1
                return None
            self._store.move_to_end(key)
            self._hits += 1
        return copy.deepcopy(value)

    def set(
        self, key: str, value: Any, ttl: float | None = None, *, generation: int | None = None
    ) -> None:
        if not _LOCAL_ONLY:
            return
        duration = self.default_ttl if ttl is None else float(ttl)
        expires_at = time.monotonic() + duration
        stored = copy.deepcopy(value) if duration > 0 else None
        with self._lock:
            if generation is not None and generation != self._generation:
                return
            if duration <= 0:
                self.invalidate(key)
                return
            if key in self._store:
                self._store.move_to_end(key)
            self._store[key] = (expires_at, stored)
            while len(self._store) > self.max_size:
                self._store.popitem(last=False)
                self._evictions += 1

    def invalidate(self, key: str) -> None:
        with self._lock:
            self._generation += 1
            self._store.pop(key, None)

    def invalidate_prefix(self, prefix: str) -> None:
        with self._lock:
            self._generation += 1
            stale = [k for k in self._store if k.startswith(prefix)]
            for key in stale:
                self._store.pop(key, None)

    def invalidate_matching(self, predicate) -> int:
        with self._lock:
            self._generation += 1
            stale = [k for k in self._store if predicate(k)]
            for key in stale:
                self._store.pop(key, None)
            return len(stale)

    def clear(self) -> None:
        with self._lock:
            self._generation += 1
            self._store.clear()

    def stats(self) -> dict[str, Any]:
        with self._lock:
            total = self._hits + self._misses
            hit_rate = round((self._hits / total) * 100, 1) if total else 0.0
            return {
                "size": len(self._store),
                "maxSize": self.max_size,
                "ttlSeconds": self.default_ttl,
                "hits": self._hits,
                "misses": self._misses,
                "evictions": self._evictions,
                "hitRatePct": hit_rate,
            }


# Carefully sized for 512 MB RAM Render Free plan
token_cache = TTLCache("tokens", default_ttl=120.0, max_size=1000)
user_cache = TTLCache("users", default_ttl=45.0, max_size=500)
roster_cache = TTLCache("roster", default_ttl=60.0, max_size=16)
dashboard_cache = TTLCache("dashboards", default_ttl=20.0, max_size=200)
teams_overview_cache = TTLCache("teams_overview", default_ttl=20.0, max_size=200)
accounting_cache = TTLCache("accounting", default_ttl=20.0, max_size=128)
operations_cache = TTLCache("operations", default_ttl=20.0, max_size=128)
members_cache = TTLCache("members", default_ttl=30.0, max_size=64)

ALL_CACHES = (
    token_cache,
    user_cache,
    roster_cache,
    dashboard_cache,
    teams_overview_cache,
    accounting_cache,
    operations_cache,
    members_cache,
)


def _to_set(value) -> set[str]:
    if not value:
        return set()
    if isinstance(value, str):
        return {value}
    return {str(v) for v in value if v}


def invalidate_task_views(
    uid: str | set[str] | list[str] | None = None,
    *,
    team_id: str | set[str] | list[str] | None = None,
    include_teams: bool = True,
) -> None:
    """Invalidate derived read caches after task/update/feedback mutations.

    Targets only affected member dashboards and team snapshots when known so
    unrelated users and teams keep warm caches under concurrent load.
    """
    uids = _to_set(uid)
    if uids:
        suffixes = tuple(f":{u}" for u in uids)
        dashboard_cache.invalidate_matching(
            lambda k: k.startswith(("mgr:", "rpt:"))
            or (k.startswith("mem:") and k.endswith(suffixes))
        )
    else:
        dashboard_cache.clear()
    if include_teams:
        tids = _to_set(team_id)
        if tids:
            tokens = tuple(f":team:{tid}:" for tid in tids)
            teams_overview_cache.invalidate_matching(
                lambda k: any(tok in k for tok in tokens) or ":team:" not in k
            )
        else:
            teams_overview_cache.clear()
    members_cache.clear()


def invalidate_user_views(uid: str | None = None) -> None:
    """Invalidate user, roster, member, team, and dashboard read caches."""
    if uid:
        suffix = f":{uid}"
        user_cache.invalidate_matching(lambda k: k.endswith(suffix))
        dashboard_cache.invalidate_matching(
            lambda k: k.startswith(("mgr:", "rpt:"))
            or (k.startswith("mem:") and k.endswith(suffix))
        )
    else:
        user_cache.clear()
        dashboard_cache.clear()
    roster_cache.clear()
    members_cache.clear()
    teams_overview_cache.clear()


def invalidate_team_views() -> None:
    members_cache.clear()
    roster_cache.clear()
    teams_overview_cache.clear()
    dashboard_cache.clear()


def invalidate_accounting_views() -> None:
    accounting_cache.clear()


def invalidate_operations_views(section: str | None = None) -> None:
    if section:
        operations_cache.invalidate_prefix(f"{section}:")
    else:
        operations_cache.clear()


def clear_all_caches() -> None:
    for cache in ALL_CACHES:
        cache.clear()


def cache_metrics() -> dict[str, Any]:
    return {cache.name: cache.stats() for cache in ALL_CACHES}

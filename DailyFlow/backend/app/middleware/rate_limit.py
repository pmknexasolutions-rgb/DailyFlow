"""Lightweight in-memory fixed-window rate limiter (zero external dependencies).

Designed to protect Render Free from accidental floods or abuse without blocking
150 legitimate users sharing an office NAT IP address.
"""

from __future__ import annotations

import hashlib
import math
import time
from collections import OrderedDict
from ipaddress import ip_address
from threading import Lock
from typing import Callable

from flask import current_app, g, jsonify, request


class RateLimiter:
    def __init__(self, max_buckets: int = 8192) -> None:
        self._lock = Lock()
        self._max_buckets = max_buckets
        self._buckets: OrderedDict[bytes, tuple[float, int]] = OrderedDict()

    def allow(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds)."""
        now = time.monotonic()
        digest = hashlib.sha256(key.encode("utf-8", errors="ignore")).digest()
        with self._lock:
            expires_at, count = self._buckets.get(digest, (0.0, 0))
            if now >= expires_at:
                expires_at = now + window_seconds
                count = 0
            count += 1
            self._buckets[digest] = (expires_at, count)
            self._buckets.move_to_end(digest)
            if len(self._buckets) > self._max_buckets:
                self._buckets.popitem(last=False)
            if count > limit:
                retry_after = max(1, math.ceil(expires_at - now))
                return False, retry_after
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = RateLimiter()


def client_ip() -> str:
    """Only trust hops explicitly configured behind a restricted reverse proxy."""
    hops = current_app.config.get("TRUSTED_PROXY_HOPS", 0)
    if hops > 0:
        chain = request.headers.get("X-Forwarded-For", "").split(",")
        if len(chain) >= hops:
            try:
                return str(ip_address(chain[-hops].strip()))
            except ValueError:
                pass
    return request.remote_addr or "unknown"


def rate_limit(
    scope: str, limit: int, window_seconds: int = 60, per_user: bool = True
) -> Callable:
    """Decorator for endpoint-specific throttling."""
    from functools import wraps

    def decorator(fn: Callable) -> Callable:
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = getattr(g, "current_user", None)
            actor = user.get("uid") if (per_user and isinstance(user, dict) and user.get("uid")) else client_ip()
            allowed, retry_after = rate_limiter.allow(
                f"{scope}:{actor}", limit=limit, window_seconds=window_seconds
            )
            if not allowed:
                resp = jsonify({"error": "Too many requests. Please wait a moment and try again."})
                resp.status_code = 429
                resp.headers["Retry-After"] = str(retry_after)
                resp.headers["X-RateLimit-Limit"] = str(limit)
                return resp
            return fn(*args, **kwargs)

        return wrapper

    return decorator

"""Shared pooled HTTP client for outbound calls (Google Apps Script, Firebase Auth REST).

Never auto-retries POST/PUT/DELETE mutations to prevent duplicate emails, uploads,
or password reset requests. Only safe idempotent GET/HEAD calls retry on transient
gateway failures.
"""

from __future__ import annotations

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


class ServiceSession(requests.Session):
    def request(self, method, url, **kwargs):
        if kwargs.get("timeout") is None:
            kwargs["timeout"] = (3, 12)
        return super().request(method, url, **kwargs)

    def get_redirect_target(self, response):
        # Apps Script returns 302 to retrieve a result via GET. Never replay a body.
        if response.status_code in (307, 308) and response.request.method not in ("GET", "HEAD"):
            return None
        return super().get_redirect_target(response)


def _build_session() -> requests.Session:
    session = ServiceSession()
    session.trust_env = False
    retry = Retry(
        total=2,
        connect=0,  # urllib3 connection retries ignore allowed_methods
        other=0,
        backoff_factor=0.3,
        status_forcelist=(502, 503, 504),
        allowed_methods=frozenset({"GET", "HEAD"}),
        raise_on_status=False,
    )
    adapter = HTTPAdapter(pool_connections=10, pool_maxsize=20, max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


http_session = _build_session()

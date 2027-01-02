"""Offline regressions for authorization, cached reads and mutation safety."""

from io import BytesIO
from types import SimpleNamespace
from unittest.mock import Mock, call

import requests
from google.api_core.exceptions import FailedPrecondition
from werkzeug.exceptions import InternalServerError

from test_api import FakeCollectionRef, FakeDocumentRef, auth_header, client, firebase_service as fs
from test_accounting import item
from app.middleware.rate_limit import RateLimiter
from app.routes import passwords, workspace
from app.services import cache, claims, mail
from app.services.http_client import http_session
from app.services.routing import MANAGER


OWNER = auth_header("token-manager")
ADMIN = auth_header("token-admin-2")
ONE = auth_header("token-member-1")
TWO = auth_header("token-member-2")
BOOKS = "/api/accounting"


def test_task_page_boundaries_and_private_history(client):
    base = "/api/tasks"
    for n in range(4):
        data = dict(title=str(n), description="Draft", assignedTo="mem-1" if n < 3 else "mem-2",
                    dueDate="2099-01-01", requestId=str(n))
        result = client.post(base, json=data, headers=OWNER)
        assert result.status_code == 201
        assert client.post(base, json=data, headers=OWNER).status_code == 409
    page = client.get(base + "?memberId=mem-2&limit=2&offset=0", headers=ONE).json
    assert page["hasMore"] and page["total"] == 3 and len(page["tasks"]) == 2
    assert all(t["assignedTo"] == "mem-1" for t in page["tasks"])
    last = client.get(base + "?limit=500&offset=2", headers=ONE).json
    assert last["limit"] == 200 and not last["hasMore"] and len(last["tasks"]) == 1
    assert client.get(base + "?offset=bad", headers=ONE).status_code == 400
    path = base + "/" + last["tasks"][0]["taskId"]
    update = dict(progress=30, explanation="Private progress", requestId="once")
    assert client.post(path + "/updates", json=update, headers=ONE).status_code == 201
    assert client.post(path + "/updates", json=update, headers=ONE).status_code == 409
    assert client.post(path + "/feedback", json={"comment": "Private review"}, headers=OWNER).status_code == 201
    assert client.put(path, json={"assignedTo": "mem-2"}, headers=OWNER).status_code == 200
    assert client.get(path, headers=ONE).status_code == 403
    assert b"Private" not in client.get(path, headers=TWO).data
    for part in ("updates", "feedback"):
        assert not client.get(path + "/" + part, headers=TWO).json[part]
        assert len(client.get(path + "/" + part, headers=OWNER).json[part]) == 1


def test_admin_literal_uid_never_hits_privileged_cache(client, monkeypatch):
    path = "/api/operations/support"
    assert client.post(path, json=dict(item, stage="Open"), headers=ONE).status_code == 201
    assert client.get(path, headers=OWNER).json["items"]
    assert client.get("/api/teams", headers=OWNER).json["users"]
    fs.db.collection("users").document("admin").set(dict(role="member", name="Member"))
    monkeypatch.setattr(fs.auth, "verify_id_token", lambda *a, **kw: {"uid": "admin"})
    assert not client.get(path, headers=TWO).json["items"]
    overview = client.get("/api/teams", headers=TWO).json
    assert not overview["users"] and not overview["teams"]


def test_document_mutations_invalidate_metadata_and_head_is_safe(client):
    from test_teams import project_fixture
    pid = project_fixture(client)
    path = f"/api/projects/{pid}/documents"

    def documents():
        return client.get("/api/teams", headers=ONE).json["teams"][0]["projects"][0]["documents"]

    assert not documents()
    result = client.post(path, headers=OWNER, data={"file": (BytesIO(b"%PDF-test"), "a.pdf")})
    doc = path + "/" + result.json["id"]
    assert len(documents()) == 1
    assert client.head(doc, headers=ONE).status_code == 200
    assert client.delete(doc, headers=OWNER).status_code == 200
    assert not documents()


def test_cache_ttl_and_user_isolation(monkeypatch):
    now = 100
    monkeypatch.setattr(cache, "time", SimpleNamespace(monotonic=lambda: now))
    first = cache.TTLCache("users", default_ttl=5)
    second = cache.TTLCache("users", default_ttl=5)
    first.set("mem-1", "Alice")
    first.set("mem-2", "Bob", ttl=10)
    assert second.get("mem-1") is None
    second.set("mem-1", "Carol")
    now = 104
    assert first.get("mem-1") == "Alice"
    assert second.get("mem-1") == "Carol"
    now = 105
    assert first.get("mem-1") is None
    assert first.get("mem-2") == "Bob"


def test_invalidate_blocks_inflight_cache_fill():
    entries = cache.TTLCache("users")
    before_read = entries.generation
    entries.invalidate("mem-1")
    entries.set("mem-1", "stale", generation=before_read)
    assert entries.get("mem-1") is None
    entries.set("mem-1", "fresh", generation=entries.generation)
    assert entries.get("mem-1") == "fresh"


def test_cache_snapshots_and_late_fill():
    entries = cache.TTLCache("test")
    old = entries.generation
    entries.invalidate_prefix("a:")
    data = {"rows": [1]}
    entries.set("a:1", data)
    data["rows"].append(2)
    entries.get("a:1")["rows"].clear()
    entries.set("a:1", {"stale": True}, generation=old)
    entries.set("a:1", {}, ttl=0, generation=old)
    assert entries.get("a:1") == {"rows": [1]}
    assert entries.get("b:1") is None


def test_member_list_variants_negative_cache_and_deactivation(client):
    path = "/api/members"
    summary = path + "?summary=1"
    assert fs.get_user("mem-new", use_cache=True) is None
    assert "mem-new" not in fs.get_users_batch(["mem-new"])
    assert all("stats" not in m for m in client.get(summary, headers=OWNER).json["members"])
    assert client.post("/api/auth/register", headers=auth_header("token-new-user"),
                       json={"name": "New"}).status_code == 201
    assert fs.get_users_batch(["mem-new"])["mem-new"]["name"] == "New"
    assert any(m["uid"] == "mem-new" for m in client.get(summary, headers=ADMIN).json["members"])
    rows = client.get(path, headers=OWNER).json["members"]
    assert all(m["role"] == "member" and "stats" in m for m in rows)
    assert any(m["role"] == "admin" for m in client.get(
        summary + "&includeAdmins=true", headers=OWNER).json["members"])
    cache.token_cache.set("token-member-1", {"uid": "mem-1"})
    assert client.put(path + "/mem-1", headers=OWNER, json={"isActive": False}).status_code == 200
    assert "mem-1" in fs.auth.revoked and fs.auth.users["mem-1"].disabled
    assert cache.token_cache.get("token-member-1") is None
    assert cache.members_cache.stats()["size"] == 0
    assert cache.user_cache.get(fs._user_cache_key("mem-1")) is None
    assert not fs.get_user("mem-1", use_cache=True)["isActive"]
    refreshed = client.get(summary, headers=OWNER).json["members"]
    assert not next(m for m in refreshed if m["uid"] == "mem-1")["isActive"]
    assert client.delete(path + "/mem-1", headers=OWNER).status_code == 200
    assert all(m["uid"] != "mem-1" for m in client.get(summary, headers=OWNER).json["members"])


def test_empty_member_list_invalidated_after_creation(client):
    users = fs.db.collections["users"]
    for uid in list(users):
        if users[uid]["role"] == "member":
            del users[uid]
    path = "/api/members?summary=1"
    assert client.get(path, headers=OWNER).json == {"members": []}
    uid = f"created-{len(fs.auth.users) + 1}"
    assert fs.get_user(uid, use_cache=True) is None
    new = dict(name="Example", email="user@example.org", password="example123")
    assert client.post("/api/members", headers=OWNER, json=new).status_code == 201
    assert fs.get_user(uid, use_cache=True)["name"] == "Example"
    assert [m["uid"] for m in client.get(path, headers=OWNER).json["members"]] == [uid]


def test_revoked_token_never_uses_warm_cache(client, monkeypatch):
    middleware_verify = Mock(wraps=fs.verify_id_token)
    monkeypatch.setattr(fs, "verify_id_token", middleware_verify)
    verify = fs.auth.verify_id_token
    checks = []

    def checked(token, check_revoked=False):
        checks.append(check_revoked)
        if check_revoked and "mem-1" in fs.auth.revoked:
            raise ValueError("private revocation detail")
        return verify(token)

    monkeypatch.setattr(fs.auth, "verify_id_token", checked)
    assert client.get("/api/auth/profile", headers=ONE).status_code == 200
    cache.token_cache.set("token-member-1", {"uid": "mem-1"})
    fs.auth.revoke_refresh_tokens("mem-1")
    for response in (client.get("/api/auth/profile", headers=ONE),
                     client.post("/api/auth/login", headers=ONE)):
        assert response.status_code == 401 and b"private" not in response.data
    assert checks == [True, True, True]
    assert middleware_verify.call_args_list == [call("token-member-1", check_revoked=True)] * 3


def test_live_profile_overrides_warm_admin_views(client):
    path = "/api/dashboard/admin"
    assert client.get(path, headers=ADMIN).status_code == 200
    assert fs.get_user("mem-4", use_cache=True)["role"] == "admin"
    ref = fs.db.collection("users").document("mem-4")
    ref.update({"role": "member"})
    assert client.get(path, headers=ADMIN).status_code == 403
    for patch in ({"isActive": False}, {"isActive": True, "removedAt": "yesterday"}):
        ref.update(patch)
        assert client.get("/api/auth/profile", headers=ADMIN).status_code == 403
    ref.delete()
    assert client.get("/api/auth/profile", headers=ADMIN).status_code == 404


def test_manager_address_cannot_be_transferred(client):
    for uid, email in (("mgr-1", "new@example.org"), ("mem-4", MANAGER)):
        assert client.put("/api/members/" + uid, headers=ADMIN, json={"email": email}).status_code == 403
    assert client.delete("/api/members/mgr-1", headers=ADMIN).status_code == 403


def test_lead_cannot_cross_team_or_keep_removed_scope(client):
    roster = fs.db.collection("organization").document("teams")
    teams = [dict(id="a", name="A", leaderId="mem-1", memberIds=["mem-1", "mem-3"], pending=[]),
             dict(id="b", name="B", leaderId="mem-2", memberIds=["mem-2"], pending=[])]
    roster.set({"version": 1, "teams": teams})
    fs.db.collection("projects").document("other").set({"teamId": "b", "memberIds": ["mem-2"]})
    for path in ("/api/members", "/api/dashboard/admin", "/api/projects/other/documents/file", BOOKS):
        assert client.get(path, headers=ONE).status_code == 403
    view = client.get("/api/teams", headers=ONE).json
    assert [t["id"] for t in view["teams"]] == ["a"] and view["teams"][0]["canAssign"]
    task = dict(title="Work", description="Test", assignedTo="mem-3", dueDate="2099-01-01")
    for change in (dict(assignedTo="mem-2"), dict(teamId="b"), dict(projectId="other")):
        assert client.post("/api/tasks", headers=ONE, json={**task, **change}).status_code == 403
    assert client.post("/api/tasks", headers=ONE, json=task).status_code == 201
    assert client.get("/api/teams", headers=ONE).json["teams"][0]["delegated"]
    teams[0]["leaderId"] = ""
    roster.update({"teams": teams})
    assert not client.get("/api/teams", headers=ONE).json["teams"][0]["canAssign"]
    assert client.post("/api/tasks", headers=ONE, json=task).status_code == 403


def test_project_document_queries_are_chunked(client, monkeypatch):
    chunks = []
    where = FakeCollectionRef.where

    def track(self, field, op, value):
        if op == "in":
            assert 0 < len(value) <= 30
        if field == "projectId" and op == "in":
            chunks.append(list(value))
        return where(self, field, op, value)

    monkeypatch.setattr(FakeCollectionRef, "where", track)
    ids = [f"p{i}" for i in range(35)]
    # Members use get_all, tasks use teamId equality, and documents use projectId IN.
    members = ["mem-1"] + [f"worker-{i}" for i in range(1, len(ids))]
    team = dict(id="civil", leaderId="mem-1", memberIds=members, pending=[])
    fs.db.collection("organization").document("teams").set({"teams": [team]})
    for pid, uid in zip(ids, members):
        if uid != "mem-1":
            fs.db.collection("users").document(uid).set(dict(name=uid, role="member"))
        fs.db.collection("projects").document(pid).set(dict(teamId="civil", memberIds=[uid]))
        fs.db.collection("tasks").document("task-" + pid).set(dict(
            taskId="task-" + pid, teamId="civil", projectId=pid, assignedBy="mem-1",
            assignedTo=uid, progress=0, status="Pending"))
        fs.db.collection("project_documents").document(pid).set(dict(projectId=pid, name=pid, size=1))
    response = client.get("/api/teams", headers=ONE)
    assert response.status_code == 200
    team = response.json["teams"][0]
    assert set(team["people"]) == set(members)
    assert {t["taskId"] for t in team["delegated"]} == {"task-" + pid for pid in ids}
    assert team["counts"]["Pending"] == len(ids)
    projects = team["projects"]
    assert len(chunks) >= 2
    assert sorted(pid for chunk in chunks for pid in chunk) == sorted(ids)
    assert len(projects) == 35 and all([d["id"] for d in p["documents"]] == [p["id"]] for p in projects)


def test_member_dashboard_and_support_isolation(client):
    dashboard = "/api/dashboard/member"
    support = "/api/operations/support"
    assert not client.get(dashboard, headers=ONE).json["tasks"]
    assert not client.get(support, headers=OWNER).json["items"]
    task = dict(title="Private", description="Task", assignedTo="mem-1", dueDate="2099-01-01")
    assert client.post("/api/tasks", headers=OWNER, json=task).status_code == 201
    assert client.get(dashboard, headers=ONE).json["tasks"][0]["title"] == "Private"
    assert not client.get(dashboard, headers=TWO).json["tasks"]
    assert client.post(support, headers=ONE, json=dict(item, stage="Open")).status_code == 201
    for actor in (OWNER, ONE):
        assert client.get(support, headers=actor).json["items"][0]["by"] == "mem-1"
    assert not client.get(support, headers=TWO).json["items"]


def test_accounting_replay_conflicts_and_write_precondition(client, monkeypatch):
    def create(**changes):
        return client.post(BOOKS, headers=OWNER, json={**item, **changes})

    assert not client.get(BOOKS, headers=OWNER).json["items"]
    assert cache.accounting_cache.stats()["size"] > 0
    result = create()
    assert result.status_code == 201
    assert cache.accounting_cache.stats()["size"] == 0
    assert create().status_code == 200
    assert create(number="different").status_code == 409
    assert create(number=item["number"].lower(), requestId="b" * 32).status_code == 409
    assert len(client.get(BOOKS, headers=OWNER).json["items"]) == 1
    path = BOOKS + "/" + result.json["id"] + "/payment"
    payment = dict(item, amount="1", requestId="c" * 32)
    assert client.post(path, headers=OWNER, json=payment).status_code == 200
    assert cache.accounting_cache.stats()["size"] == 0
    assert client.post(path, headers=OWNER, json=dict(payment, amount="2")).status_code == 409
    options = []

    def conflict(self, patch, option=None):
        options.append(option)
        raise FailedPrecondition("private conflict details")

    monkeypatch.setattr(FakeDocumentRef, "update", conflict)
    res = client.post(path, headers=OWNER, json=dict(payment, requestId="d" * 32))
    assert res.status_code == 409 and options == [{"last_update_time": 1}]
    assert b"private" not in res.data
    assert len(client.get(BOOKS, headers=OWNER).json["items"][0]["payments"]) == 1


def test_claim_visibility_and_invalidation(client, monkeypatch):
    monkeypatch.setattr(claims.mail, "send_notification", lambda *args: "Submitted")
    overview = BOOKS + "/reimbursements"
    for path in (BOOKS, overview):
        assert not client.get(path, headers=OWNER).json["items"]
    data = dict(item, kind="bill", upi="private@bank")
    response = client.post(BOOKS + "/mine", headers=ONE, json=data)
    path = BOOKS + "/" + response.json["id"]
    assert client.get(BOOKS, headers=OWNER).json["items"][0]["upi"] == data["upi"]
    assert "upi" not in client.get(BOOKS, headers=ADMIN).json["items"][0]
    assert client.get(overview, headers=ADMIN).status_code == 403
    assert client.get(overview, headers=OWNER).json["items"][0]["decision"] == "Pending"
    assert client.post(path + "/approve", headers=OWNER).status_code == 200
    assert client.get(overview, headers=OWNER).json["items"][0]["decision"] == "Approved"
    assert client.get(BOOKS, headers=ADMIN).json["items"][0]["claimStatus"] == "Approved"
    fs.db.collection("accounting").document("legacy").set(dict(data, createdAt="2020"))
    cache.invalidate_accounting_views()
    assert b"private@bank" not in client.get(BOOKS, headers=ADMIN).data


def test_receipt_cache_and_conflict_cleanup(client, monkeypatch):
    key = client.post(BOOKS, headers=OWNER, json=dict(item, kind="bill")).json["id"]
    monkeypatch.setattr(workspace, "upload", lambda name, raw: dict(driveId=name, digest=name))

    def upload(name):
        return client.post(BOOKS + "/" + key + "/receipts", headers=OWNER,
                           data={"file": (BytesIO(b"%PDF-" + name.encode()), name)})

    assert "receipts" not in client.get(BOOKS, headers=OWNER).json["items"][0]
    assert upload("one.pdf").status_code == 201
    assert len(client.get(BOOKS, headers=OWNER).json["items"][0]["receipts"]) == 1

    def conflict(self, patch, option):
        assert option == {"last_update_time": 1}
        raise FailedPrecondition("concurrent edit")

    monkeypatch.setattr(FakeDocumentRef, "update", conflict)
    assert upload("two.pdf").status_code == 409
    assert list(fs.db.collections["drive_trash"]) == [key + "-two.pdf"]


def test_concurrent_claim_retry_is_rejected(client, monkeypatch):
    monkeypatch.setattr(claims.mail, "send_notification", lambda *args: "Unconfirmed")
    key = client.post(BOOKS + "/mine", headers=ONE, json=dict(item, kind="bill")).json["id"]
    path = BOOKS + "/" + key + "/retry"
    attempts = []

    def send(*args):
        with client.application.test_client() as other:
            attempts.append(other.post(path, headers=OWNER).status_code)
        return "Submitted"

    monkeypatch.setattr(claims.mail, "send_notification", send)
    assert client.post(path, headers=OWNER).json == {"mail": "Submitted"}
    assert attempts == [409]
    assert client.get(BOOKS, headers=OWNER).json["items"][0]["claimMail"] == "Submitted"


def test_no_post_retries_or_body_replays(monkeypatch):
    url = "https://script.google.com/macros/s/test/exec"
    adapter = http_session.get_adapter(url)
    retry = adapter.max_retries
    assert retry.connect == retry.other == 0
    assert retry.is_retry("GET", 503)
    assert not any(retry.is_retry("POST", status, has_retry_after=True)
                   for status in (429, 502, 503, 504))
    attempts = []

    def redirect(request, **kwargs):
        attempts.append(request.method)
        assert all(0 < part <= 30 for part in kwargs["timeout"])
        response = requests.Response()
        response.request = request
        response.status_code = status
        response.url = url
        response.headers["Location"] = url + "/next"
        response._content = b""
        return response

    monkeypatch.setattr(adapter, "send", redirect)
    for status in (307, 308):
        assert http_session.post(url, json={"test": True}).status_code == status
    assert attempts == ["POST", "POST"]


def test_mutations_have_timeouts(client, monkeypatch):
    calls = []

    def timeout(url, **kwargs):
        calls.append(kwargs)
        raise requests.Timeout("private timeout detail")

    monkeypatch.setattr(http_session, "post", timeout)
    monkeypatch.setenv("DAILYFLOW_MAIL_SECRET", "test")
    monkeypatch.setenv("FIREBASE_WEB_API_KEY", "test")
    url = "https://script.google.com/macros/s/test/exec"
    assert not mail.submit(url, {})
    try:
        workspace.remote("setup", state=dict(url=url, instance="test"))
    except workspace.StorageError:
        pass
    else:
        raise AssertionError("Workspace accepted a timeout")
    monkeypatch.setattr(passwords, "_windows", passwords.OrderedDict())
    user = fs.auth.users["mem-1"]
    monkeypatch.setattr(fs.auth, "get_user_by_email", lambda email: user, raising=False)
    res = client.post("/api/auth/forgot-password", json={"email": user.email})
    assert res.status_code == 503 and b"private" not in res.data
    assert len(calls) == 3 and calls[-1]["allow_redirects"] is False
    assert all(0 < part <= 30 for call in calls for part in call["timeout"])


def test_global_limit_shared_by_head_and_get(client, monkeypatch):
    now = 100
    monkeypatch.setattr("app.middleware.rate_limit.time", SimpleNamespace(monotonic=lambda: now))
    limiter = RateLimiter()
    allow = limiter.allow
    monkeypatch.setattr(limiter, "allow", lambda key, **kw: allow(key, 1, kw["window_seconds"]))
    monkeypatch.setattr("app.rate_limiter", limiter)
    client.application.config.update(TESTING=False, TRUSTED_PROXY_HOPS=0)
    monkeypatch.setattr(client.application.logger, "disabled", True)
    path = "/api/auth/profile"
    assert client.head(path, headers=ONE).status_code == 200
    now = 159
    res = client.get(path, headers={**ONE, "X-Forwarded-For": "192.0.2.33"})
    assert res.status_code == 429 and res.json["error"]
    assert res.headers["Retry-After"] == "1"
    assert "no-store" in res.headers["Cache-Control"]
    now = 160
    assert client.get(path, headers=ONE).status_code == 200


def test_server_errors_hide_internal_details(client, monkeypatch):
    logs = []
    monkeypatch.setattr(client.application.logger, "error", logs.append)
    for error in (RuntimeError("private database path"), InternalServerError("private traceback")):
        def fail(*args, **kwargs):
            raise error

        monkeypatch.setattr(fs, "get_user", fail)
        response = client.get("/api/auth/profile", headers=ONE)
        assert response.status_code == 500 and response.json["error"]
        assert b"private" not in response.data and b"traceback" not in response.data.lower()
    assert len(logs) == 2 and all("private" not in entry for entry in logs)

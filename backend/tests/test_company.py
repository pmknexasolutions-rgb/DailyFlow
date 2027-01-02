import json
from app.services.mail import signature
from types import SimpleNamespace
from test_api import client, auth_header
from app.routes.company import MANAGER

OWNER = auth_header("token-manager")
ADMIN = auth_header("token-admin-2")
MEMBER = auth_header("token-member-1")
OTHER = auth_header("token-member-2")
URL = "/api/requests"
LEAVE = dict(kind="Leave", start="2099-04-01", end="2099-04-02", reason="Family event")


def test_request_and_decision_emails(client, monkeypatch):
    sent = []
    monkeypatch.setenv("DAILYFLOW_MAIL_SECRET", "testing")

    def post(url, **kw):
        assert kw["json"]["mac"] == signature(kw["json"]["payload"])
        msg = json.loads(kw["json"]["payload"])
        if not msg.get("check"):
            sent.append(msg)
        return SimpleNamespace(ok=True, json=lambda: {
            "ok": True, "proof": signature("confirmed:" + msg["nonce"])})

    monkeypatch.setattr("app.services.mail.http_session.post", post)
    assert client.post("/api/mail/setup", headers=ADMIN).status_code == 403
    web = client.post("/api/mail/setup", headers=OWNER, json={"private": False}).json["script"]
    assert web.startswith("// DailyFlow WEB APP") and "function doPost(e)" in web
    assert "connectDailyFlow" not in web
    path = "/api/mail/connect"
    config = {"url": "https://script.google.com/macros/s/test/exec"}
    assert client.post(path, headers=MEMBER, json=config).status_code == 403
    assert client.post(path, headers=OWNER, json={"url": "https://example.org"}).status_code == 400
    assert client.post(path, headers=OWNER, json=config).status_code == 200
    assert not sent
    request = client.post(URL, headers=MEMBER, json=dict(LEAVE, email="ignored@example.com"))
    assert request.status_code == 201
    assert sent[0]["to"] == MANAGER
    for text in ("Family event", "Member 1", request.json["id"]):
        assert text in sent[0]["text"]
    assert client.post(URL, headers=MEMBER, json=LEAVE).status_code == 409
    for headers in (OTHER, ADMIN):
        assert client.get(URL, headers=headers).json["items"] == []
    path = URL + "/" + request.json["id"] + "/decision"
    for headers in (ADMIN, MEMBER):
        assert client.post(path, headers=headers, json=dict(status="Approved")).status_code == 403
    assert client.post(path, headers=OWNER, json=dict(status="Approved")).status_code == 200
    assert client.post(path, headers=OWNER, json=dict(status="Declined")).status_code == 409
    assert len(sent) == 2
    assert sent[1]["to"] == "member1@gmrit.edu.in"
    assert "approved" in sent[1]["text"]
    assert client.get(URL, headers=MEMBER).json["items"][0]["status"] == "Approved"


def test_permission_retry(client, monkeypatch):
    monkeypatch.delenv("DAILYFLOW_MAIL_SECRET", raising=False)
    data = dict(LEAVE, kind="Outside permission", out="13:00", back="12:00")
    assert client.post(URL, headers=MEMBER, json=data).status_code == 400
    r = client.post(URL, headers=MEMBER, json=dict(data, back="15:00"))
    assert r.json["mail"] == "Not configured"
    path = URL + "/" + r.json["id"] + "/retry"
    assert client.post(path, headers=MEMBER).status_code == 403
    monkeypatch.setattr("app.services.mail.endpoint", lambda: "https://example.org")
    monkeypatch.setattr("app.services.mail.http_session.post", lambda *a, **k: SimpleNamespace(ok=False, json=lambda: {}))
    assert client.post(path, headers=OWNER).json["mail"] == "Unconfirmed"
    assert client.get(URL, headers=OWNER).json["items"][0]["back"] == "15:00"


def test_portfolio(client):
    url = "/api/showcase"
    data = dict(title="Portal", objective="Team tools", technologies="React",
                url="https://example.org/", readme="More details")
    for headers in (ADMIN, MEMBER):
        assert client.post(url, headers=headers, json=data).status_code == 403
    assert client.post(url, headers=OWNER, json=dict(data, url="javascript:bad")).status_code == 400
    path = url + "/" + client.post(url, headers=OWNER, json=data).json["id"]
    assert client.put(path, headers=ADMIN, json=data).status_code == 403
    assert client.get(path).status_code == 401
    assert client.get(path, headers=MEMBER).json["readme"] == "More details"
    assert client.get(url, headers=MEMBER).json["items"][0]["title"] == "Portal"


def test_contacts(client):
    url = "/api/directory"
    assert client.get(url, headers=MEMBER).status_code == 403
    for category in ("Interns", "Employees", "Clients", "Vendors"):
        data = dict(name="Person", category=category)
        assert client.post(url, headers=MEMBER, json=data).status_code == 403
        path = url + "/" + client.post(url, headers=ADMIN, json=data).json["id"]
        assert client.put(path, headers=ADMIN, json=dict(data, detail="Studio")).status_code == 200
    assert len(client.get(url, headers=OWNER).json["items"]) == 4


def test_private_mail(client, monkeypatch):
    monkeypatch.setenv("DAILYFLOW_MAIL_SECRET", "local-test")
    path = "/api/mail/worker"
    setup = "/api/mail/setup"
    assert client.post(setup, headers=ADMIN, json={"private": True}).status_code == 403
    script = client.post(setup, headers=OWNER, json={"private": True}).json["script"]
    token = script.split('DAILYFLOW_TOKEN = "')[1].split('"')[0]
    worker = auth_header(token)
    def call(action, **kwargs):
        return client.post(path, headers=worker, json=dict(action=action, **kwargs))
    assert call("poll").status_code == 403
    assert client.post(path, headers=MEMBER, json=dict(action="install")).status_code == 403
    assert call("install").status_code == 200
    assert call("poll").json["jobs"] == []
    req = client.post(URL, headers=MEMBER, json=LEAVE).json
    assert req["mail"] == "Queued"
    job = call("poll").json["jobs"][0]
    assert job["to"] == MANAGER and LEAVE["reason"] in job["text"]
    assert call("sent", id=job["id"]).status_code == 200
    assert call("poll").json["jobs"] == []
    client.post(URL + "/" + req["id"] + "/decision", headers=OWNER, json={"status":"Approved"})
    call("sent", id=job["id"])
    decision = call("poll").json["jobs"][0]
    assert decision["to"] == "member1@gmrit.edu.in" and "approved" in decision["text"]
    call("failed", id=decision["id"])
    assert client.post(URL + "/" + req["id"] + "/retry", headers=OWNER).json["mail"] == "Queued"
    call("sent", id=decision["id"])
    assert call("poll").json["jobs"] == []


def test_google_denied(client, monkeypatch):
    monkeypatch.setenv("DAILYFLOW_MAIL_SECRET", "local-test")
    monkeypatch.setattr("app.services.mail.http_session.post", lambda *a, **k: SimpleNamespace(status_code=403))
    response = client.post("/api/mail/connect", headers=OWNER,
                           json={"url":"https://script.google.com/macros/s/test/exec"})
    assert "Google denied access" in response.json["error"]


def test_missing_web_handler(client, monkeypatch):
    monkeypatch.setenv("DAILYFLOW_MAIL_SECRET", "local-test")
    monkeypatch.setattr("app.services.mail.http_session.post", lambda *a, **k: SimpleNamespace(
        status_code=200, text="<html>Script function not found: doPost</html>"))
    response = client.post("/api/mail/connect", headers=OWNER,
                           json={"url":"https://script.google.com/macros/s/test/exec"})
    assert response.status_code == 400 and "doPost" in response.json["error"]

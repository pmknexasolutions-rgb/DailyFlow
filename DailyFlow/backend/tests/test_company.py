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
    monkeypatch.setenv("RESEND_API_KEY", "test")
    monkeypatch.setenv("RESEND_FROM", "test@example.com")

    def post(url, **kw):
        sent.append(kw)
        return SimpleNamespace(ok=True, json=lambda: {"id": "accepted"})

    monkeypatch.setattr("app.routes.company.requests.post", post)
    request = client.post(URL, headers=MEMBER, json=dict(LEAVE, email="ignored@example.com"))
    assert request.status_code == 201
    assert sent[0]["json"]["to"] == [MANAGER]
    for text in ("Family event", "Member 1", request.json["id"]):
        assert text in sent[0]["json"]["text"]
    assert client.post(URL, headers=MEMBER, json=LEAVE).status_code == 409
    for headers in (OTHER, ADMIN):
        assert client.get(URL, headers=headers).json["items"] == []
    path = URL + "/" + request.json["id"] + "/decision"
    for headers in (ADMIN, MEMBER):
        assert client.post(path, headers=headers, json=dict(status="Approved")).status_code == 403
    assert client.post(path, headers=OWNER, json=dict(status="Approved")).status_code == 200
    assert client.post(path, headers=OWNER, json=dict(status="Declined")).status_code == 409
    assert len(sent) == 2
    assert sent[1]["json"]["to"] == ["member1@gmrit.edu.in"]
    assert "approved" in sent[1]["json"]["text"]
    assert client.get(URL, headers=MEMBER).json["items"][0]["status"] == "Approved"


def test_permission_retry(client, monkeypatch):
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    data = dict(LEAVE, kind="Outside permission", out="13:00", back="12:00")
    assert client.post(URL, headers=MEMBER, json=data).status_code == 400
    r = client.post(URL, headers=MEMBER, json=dict(data, back="15:00"))
    assert r.json["mail"] == "Not configured"
    path = URL + "/" + r.json["id"] + "/retry"
    assert client.post(path, headers=MEMBER).status_code == 403
    monkeypatch.setenv("RESEND_FROM", "test@example.com")
    monkeypatch.setenv("RESEND_API_KEY", "test")
    monkeypatch.setattr("app.routes.company.requests.post", lambda *a, **k: SimpleNamespace(ok=False))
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

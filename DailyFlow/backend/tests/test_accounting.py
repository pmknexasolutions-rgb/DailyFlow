from test_api import client, auth_header

admin = auth_header("token-manager")
member = auth_header("token-member-1")
url = "/api/accounting"
item = dict(
    kind="invoice",
    requestId="a" * 32,
    date="2026-01-01",
    due="2026-01-31",
    title="Web development",
    client="Example",
    number="Web/01",
    amount="500.25",
)


def test_private_books(client):
    assert client.get(url).status_code == 401
    assert client.get(url, headers=member).status_code == 403
    assert client.post(url, headers=member, json=item).status_code == 403
    for kind in ("income", "expense"):
        for bad in ("0", "-1", "0.005", "NaN", "1e4"):
            assert (
                client.post(
                    url, headers=admin, json=dict(item, kind=kind, amount=bad)
                ).status_code
                == 400
            )
        data = dict(item, kind=kind, requestId=("b" if kind == "income" else "c") * 32)
        assert client.post(url, headers=admin, json=data).status_code == 201
        assert client.post(url, headers=admin, json=data).status_code == 200
    result = client.get(url, headers=admin)
    assert len(result.json["items"]) == 2
    assert all(row["amount"] == 50025 for row in result.json["items"])
    assert "no-store" in result.headers["Cache-Control"]


def test_invoice_and_payments(client):
    def post(path, data):
        return client.post(path, headers=admin, json=data)

    assert post(url, dict(item, due="2025-12-01")).status_code == 400
    path = url + "/" + post(url, item).json["id"]
    assert post(url, dict(item, requestId="c" * 32)).status_code == 409
    pay = path + "/payment"
    part = dict(amount="200.10", date="2026-01-05", requestId="b" * 32)
    assert client.post(pay, headers=member, json=part).status_code == 403
    assert post(pay, part).status_code == 200
    assert post(pay, part).status_code == 200
    assert post(pay, dict(part, requestId="c" * 32, amount="300.16")).status_code == 400
    assert post(pay, dict(part, requestId="c" * 32, amount="300.15")).status_code == 200
    assert len(client.get(url, headers=admin).json["items"][0]["payments"]) == 2
    void = path + "/void"
    assert post(void, dict(reason="Duplicate")).status_code == 409
    for key in ["b", "c"]:
        assert (
            post(void, dict(reason="Correction", paymentId=key * 32)).status_code == 200
        )
    assert post(void, dict(reason="Correction")).status_code == 200
    assert post(pay, part).status_code == 409


def test_payables_and_assets(client):
    for kind in ["bill", "asset"]:
        data = dict(item, kind=kind, category="Equipment")
        if kind == "bill":
            assert client.post(url, headers=admin, json=data).status_code == 400
            data["category"] = "Cost of sales"
        res = client.post(url, headers=admin, json=data)
        assert res.status_code == 201
        response = client.post(
            url + "/" + res.json["id"] + "/payment", headers=admin, json=data
        )
        assert response.status_code == (200 if kind == "bill" else 400)


def test_registers(client):
    for section in [
        "stock",
        "buying",
        "selling",
        "manufacturing",
        "quality",
        "support",
    ]:
        path = "/api/operations/" + section
        result = client.get(path, headers=admin)
        stages = result.json["stages"]
        data = dict(item, stage=stages[0], detail="Supplier", quantity="10")
        if section != "support":
            assert client.get(path, headers=member).status_code == 403
            assert client.post(path, headers=member, json=data).status_code == 403
        assert client.post(path, headers=admin, json=data).status_code == 201
        assert client.post(path, headers=admin, json=data).status_code == 200
        change = dict(data, previous=stages[0], stage=stages[1], update=True)
        assert client.post(path, headers=member, json=change).status_code == 403
        assert client.post(path, headers=admin, json=change).status_code == (
            403 if section == "stock" else 200
        )
        if section == "support":
            assert not client.get(path, headers=member).json["items"]
            assert (
                client.post(
                    path, headers=member, json=dict(data, requestId="c" * 32)
                ).status_code
                == 201
            )
            assert len(client.get(path, headers=member).json["items"]) == 1


def test_member_submissions(client):
    mine = url + "/mine"
    assert client.get(mine).status_code == 401
    for kind in ("income", "expense", "asset"):
        assert (
            client.post(mine, headers=member, json=dict(item, kind=kind)).status_code
            == 403
        )
    for kind in ("invoice", "bill"):
        data = dict(item, kind=kind, by="mem-2", payments=[{"amount": 1}])
        response = client.post(mine, headers=member, json=data)
        assert response.status_code == 201
        assert client.post(mine, headers=member, json=data).status_code == 200
        path = url + "/" + response.json["id"]
        for action in ("payment", "void"):
            assert (
                client.post(path + "/" + action, headers=member, json=data).status_code
                == 403
            )
        payment = dict(item, amount="12.50", note="admin only")
        if kind == "bill":
            assert (
                client.post(path + "/payment", headers=admin, json=payment).status_code
                == 409
            )
            assert (
                client.post(path + "/approve", headers=admin, json={}).status_code
                == 200
            )
            payment.update(method="Cash")
        assert (
            client.post(path + "/payment", headers=admin, json=payment).status_code
            == 200
        )
    assert client.get(mine, headers=auth_header("token-member-2")).json["items"] == []
    assert (
        client.post(url, headers=admin, json=dict(item, number="other")).status_code
        == 201
    )
    all_rows = client.get(url, headers=admin).json["items"]
    assert len(all_rows) == 3
    assert sum(r["by"] == "mem-1" for r in all_rows) == 2
    rows = client.get(mine, headers=member).json["items"]
    assert {r["kind"] for r in rows} == {"invoice", "bill"}
    assert len(rows) == 2 and all(
        r["payments"][0]["amount"] == 1250 and "note" not in r["payments"][0]
        for r in rows
    )


def test_receipt_access(client, monkeypatch):
    from app.routes import workspace
    from hashlib import sha256
    from io import BytesIO

    store = {}

    def upload(name, data):
        key = str(len(store))
        store[key] = data
        return dict(driveId=key, digest=sha256(data).hexdigest())

    monkeypatch.setattr(workspace, "upload", upload)
    monkeypatch.setattr(workspace, "download", lambda meta: store[meta["driveId"]])
    other = auth_header("token-member-2")
    key = client.post(url + "/mine", headers=member, json=dict(item, kind="bill")).json[
        "id"
    ]
    path = url + "/" + key + "/receipts"
    raw = b"%PDF-1.4\nTest"

    def post(headers, data=raw, name="bill.pdf", route=path):
        return client.post(route, headers=headers, data={"file": (BytesIO(data), name)})

    assert post({}).status_code == 401
    assert post(other).status_code == 404
    assert post(member, b"bad").status_code == 400
    assert post(member, raw + b"a" * (5 * 1024**2)).status_code == 400
    assert post(member, raw, "test.html").status_code == 400
    assert post(member).status_code == 201
    receipt = post(member)
    assert receipt.status_code == 200 and len(store) == 1
    link = path + "/" + receipt.json["id"]
    assert client.get(link, headers=other).status_code == 404
    for actor in (member, admin):
        result = client.get(link, headers=actor)
        assert (
            result.data == raw and "attachment" in result.headers["Content-Disposition"]
        )
    assert post(admin, b"\xff\xd8\xfftest", "image.jpeg").status_code == 201
    for route, actor in [(url, admin), (url + "/mine", member)]:
        bill = client.get(route, headers=actor).json["items"][0]
        assert len(bill["receipts"]) == 2 and bill["payments"] == []
        assert "driveId" not in str(bill)
    inv = client.post(url, headers=admin, json=item).json["id"]
    assert post(admin, route=url + "/" + inv + "/receipts").status_code == 404
    assert (
        client.post(
            url + "/" + key + "/void", headers=admin, json={"reason": "Test"}
        ).status_code
        == 200
    )
    assert post(admin).status_code == 409


def test_claim_lifecycle(client, monkeypatch):
    from app.services import claims

    sent = []
    monkeypatch.setattr(
        claims.mail, "send_notification", lambda *args: sent.append(args) or "Submitted"
    )
    other = auth_header("token-admin-2")

    def submit(number):
        response = client.post(
            url + "/mine",
            headers=member,
            json=dict(
                item,
                kind="bill",
                number=number,
                requestId=number.lower() * 32,
                upi="test@bank",
                claimName="Someone else",
                decision="Approved",
            ),
        )
        assert response.status_code == 201
        return url + "/" + response.json["id"]

    def current():
        return client.get(url + "/mine", headers=member).json["items"][0]

    path = submit("A")
    assert current()["claimStatus"] == "Pending"
    assert current()["claimName"] != "Someone else"
    assert sent[-1][0] == claims.MANAGER and "test@bank" not in str(sent)
    assert "upi" not in client.get(url, headers=other).json["items"][0]
    assert client.post(path + "/approve", headers=other, json={}).status_code == 403
    assert client.post(path + "/reject", headers=admin, json={}).status_code == 400
    assert (
        client.post(
            path + "/reject", headers=admin, json={"reason": "Duplicate"}
        ).status_code
        == 200
    )
    assert current()["reason"] == "Duplicate" and current()["claimStatus"] == "Rejected"
    assert client.post(path + "/approve", headers=admin, json={}).status_code == 409
    assert client.post(path + "/payment", headers=admin, json=item).status_code == 409
    path = submit("B")
    assert client.post(path + "/approve", headers=admin, json={}).status_code == 200
    assert current()["claimStatus"] == "Approved"
    assert sent[-1][0] == "member1@gmrit.edu.in"

    def pay(**kw):
        return client.post(
            path + "/payment", headers=admin, json=dict(item, **kw)
        ).status_code

    assert pay(method="Bank transfer") == 400
    assert pay(method="UPI", transaction="p1", amount="100") == 200
    assert current()["claimStatus"] == "Partially paid"
    assert pay(method="UPI", transaction="p1", amount="100", requestId="b" * 32) == 409
    assert pay(method="Cash", amount="400.26", requestId="b" * 32) == 400
    assert pay(method="Cash", amount="400.25", requestId="b" * 32) == 200
    overview = url + "/reimbursements"
    assert client.get(overview, headers=other).status_code == 403
    assert client.get(overview, headers=member).status_code == 403
    totals = client.get(overview, headers=admin).json["items"]
    assert sum(r["amount"] for r in totals if r["decision"] == "Approved") == 50025
    assert "test@bank" not in str(totals)
    assert current()["claimStatus"] == "Completed" and "Completed" in sent[-1][1]
    assert (
        client.post(
            path + "/void",
            headers=admin,
            json=dict(paymentId="b" * 32, reason="Correction"),
        ).status_code
        == 200
    )
    assert current()["claimStatus"] == "Partially paid"


def test_claim_mail_worker(client, monkeypatch):
    from app.routes import company
    from app.services import claims

    monkeypatch.setattr(claims.mail, "send_notification", lambda *args: "Queued")
    monkeypatch.setattr(company, "authorize_worker", lambda *args: True)
    client.post(url + "/mine", headers=member, json=dict(item, kind="bill"))

    def worker(action, **kwargs):
        return client.post("/api/mail/worker", json=dict(action=action, **kwargs)).json

    job = worker("poll")["jobs"][0]
    assert job["to"] == claims.MANAGER
    assert worker("sent", id=job["id"])["ok"]
    assert not worker("poll")["jobs"]

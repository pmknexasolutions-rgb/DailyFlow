from test_api import auth_header, client, firebase_service

ADMIN = auth_header("token-manager")
ONE = auth_header("token-member-1")
TWO = auth_header("token-member-2")


def project_fixture(client):
    teams = client.get("/api/teams", headers=ADMIN).json
    assert (
        len(teams["teams"]) == 5
        and sum(len(t["pending"]) for t in teams["teams"]) == 13
    )
    team = dict(
        name="Marketing", memberIds=["mem-1", "mem-2"], version=0, leaderId="mem-2"
    )
    assert client.put("/api/teams/marketing", json=team, headers=TWO).status_code == 403
    assert (
        client.put("/api/teams/marketing", json=team, headers=ADMIN).status_code == 200
    )
    assert (
        client.post(
            "/api/teams", json=dict(team, version=1, name="Other"), headers=ADMIN
        ).status_code
        == 400
    )
    assert client.post("/api/teams", json=team, headers=ADMIN).status_code == 409
    payload = dict(
        teamId="marketing",
        title="Launch",
        startDate="2026-01-01",
        endDate="2026-02-01",
        memberIds=["mem-1"],
        priority="High",
    )
    assert client.post("/api/projects", json=payload, headers=TWO).status_code == 403
    return client.post("/api/projects", json=payload, headers=ADMIN).json["id"]


def test_team_work(client):
    pid = project_fixture(client)
    task = dict(
        title="Design",
        description="Cover",
        assignedTo="mem-1",
        assignedDate="2026-01-01",
        dueDate="2026-01-09",
        projectId=pid,
    )
    assert (
        client.post(
            "/api/tasks", json=dict(task, assignedTo="mem-2"), headers=ADMIN
        ).status_code
        == 400
    )
    t = client.post("/api/tasks", json=task, headers=ADMIN).json["task"]
    path = "/api/tasks/" + t["taskId"] + "/updates"
    assert client.post(path, json=dict(progress=20), headers=ONE).status_code == 400
    assert (
        client.post(
            path, json=dict(progress=20, explanation="test"), headers=TWO
        ).status_code
        == 403
    )
    for v, s in [
        (0, "Pending"),
        (1, "Processing"),
        (99, "Processing"),
        (100, "Completed"),
        (50, "Processing"),
    ]:
        r = client.post(
            path,
            json=dict(progress=v, explanation="test", status="Completed"),
            headers=ONE,
        )
        assert r.json["task"]["status"] == s
    assert len(client.get(path, headers=ONE).json["updates"]) == 5
    data = client.get("/api/teams", headers=TWO).json
    assert not data["users"] and len(data["teams"]) == 1
    team = data["teams"][0]
    assert team["progress"] == 25 and team["scores"]["mem-2"] == 0
    assert team["projects"][0]["documents"] == [] and "tasks" not in team["projects"][0]
    assert (
        client.put(
            "/api/teams/marketing",
            json=dict(name="M", memberIds=[], version=1),
            headers=ADMIN,
        ).status_code
        == 409
    )
    assert (
        client.delete(
            "/api/members/mem-1?permanent=true",
            headers={**ADMIN, "X-Confirm-Delete": "mem-1"},
        ).status_code
        == 409
    )
    assert client.delete("/api/members/mem-1", headers=ADMIN).status_code == 200
    assert client.get("/api/teams", headers=ONE).status_code == 403
    assert client.get("/api/tasks/" + t["taskId"], headers=ADMIN).status_code == 200


def test_weighting():
    from app.routes.teams import metrics

    tasks = [
        dict(taskId=str(i), assignedTo=u, progress=v, status="Processing")
        for i, (u, v) in enumerate(zip("aabcd", [70, 90, 60, 40, 20]))
    ]
    assert metrics("abcd", tasks + tasks)["progress"] == 50
    assert metrics("abcde", tasks)["progress"] == 40


def test_deletion(client):
    assert client.delete("/api/members/mgr-1", headers=ADMIN).status_code == 400
    assert client.delete("/api/members/mem-2", headers=ONE).status_code == 403
    path = "/api/members/mem-2?permanent=true"
    assert client.delete(path, headers=ADMIN).status_code == 400
    assert (
        client.delete(path, headers={**ADMIN, "X-Confirm-Delete": "mem-2"}).status_code
        == 200
    )
    assert not firebase_service.get_user("mem-2")


def test_project_documents(client, monkeypatch):
    import io
    from unittest.mock import MagicMock
    from app.routes import documents

    store = MagicMock()
    monkeypatch.setattr(documents, "bucket", lambda: store)
    path = "/api/projects/" + project_fixture(client) + "/documents"

    def upload(url=path, name="a.pdf", data=b"%PDF-test", headers=ADMIN):
        return client.open(
            url,
            method="POST" if url == path else "PUT",
            headers=headers,
            data={"file": (io.BytesIO(data), name)},
        )

    assert upload(headers=ONE).status_code == 403
    assert upload(name="a.exe").status_code == 400
    assert upload(data=b"invalid").status_code == 400
    assert not documents.valid_file("pdf", b"%PDF-" + b"x" * documents.LIMIT)
    payload = b"%PDF-" + b"A" * documents.CHUNK + b"end"
    item = path + "/" + upload(data=payload).json["id"]
    assert not store.blob.called
    assert client.get(item, headers=ONE).data == payload
    assert client.get(item, headers=TWO).data == payload
    assert client.get(item+"?view=1",headers=TWO).mimetype=="application/pdf"
    project = client.get("/api/teams",headers=TWO).json["teams"][0]["projects"][0]
    assert not project["allowed"] and project["documents"][0]["name"]=="a.pdf"
    assert client.get(item).status_code==401
    assert client.delete(item,headers=TWO).status_code==403
    assert upload(item, headers=TWO).status_code==403
    assert len(firebase_service.db.collections["project_file_parts"])==2
    assert upload(item).status_code==201
    assert len(firebase_service.db.collections["project_file_parts"])==1
    assert client.get(item, headers=ONE).data == b"%PDF-test"
    assert client.put("/api/teams/marketing",json=dict(version=1,name="Marketing",memberIds=["mem-1"]),headers=ADMIN).status_code==200
    assert client.get(item, headers=TWO).status_code == 403
    assert upload(item, headers=ONE).status_code == 403
    assert client.delete(item, headers=ONE).status_code == 403
    assert upload(item).status_code == 201
    assert client.delete(item, headers=ADMIN).status_code == 200
    assert client.get(item, headers=ONE).status_code == 404
    assert not firebase_service.db.collections["project_file_parts"]


def test_project_deletion(client):
    pid = project_fixture(client)
    db = firebase_service.db
    path = "/api/projects/" + pid
    for collection, key, data in [
        ("tasks", "one", {"projectId": pid}),
        ("feedback", "f", {"taskId": "one"}),
        ("task_updates", "u", {"taskId": "one"}),
        ("project_documents", "doc", {"projectId": pid, "chunks": ["part"], "size": 5}),
        ("project_file_parts", "part", {"data": b"hello"}),
        ("tasks", "other", {"projectId": "outside"}),
        ("feedback", "keep", {"taskId": "other"}),
    ]:
        db.collection(collection).document(key).set(data)
    body = dict(confirm=pid, taskIds=["one"], fileIds=["doc"])
    assert client.delete(path, headers=ONE, json=body).status_code == 403
    assert client.delete("/api/tasks/one", headers=ONE).status_code == 403
    assert client.delete(path, headers=ADMIN, json={}).status_code == 400
    assert client.delete(path, headers=ADMIN, json=dict(body, fileIds=[])).status_code == 409
    assert client.delete(path, headers=ADMIN, json=body).status_code == 200
    for collection in ("projects", "task_updates", "project_documents", "project_file_parts"):
        assert not db.collections[collection]
    assert list(db.collections["tasks"]) == ["other"]
    assert list(db.collections["feedback"]) == ["keep"]

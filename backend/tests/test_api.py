from __future__ import annotations

import os
import sys
from copy import deepcopy
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.services.firebase_service import firebase_service


class FakeDocSnapshot:
    def __init__(self, doc_id: str, data: dict | None):
        self.id = doc_id
        self._data = deepcopy(data) if data is not None else None
        self.update_time = 1
        self.exists = data is not None

    def get(self, key):
        return self._data[key]

    def to_dict(self):
        return deepcopy(self._data) if self._data is not None else None


class FakeDocumentRef:
    def __init__(self, store: dict[str, dict], doc_id: str):
        self._store = store
        self._doc_id = doc_id
        self.id = doc_id

    def get(self):
        return FakeDocSnapshot(self._doc_id, self._store.get(self._doc_id))

    def set(self, data: dict, merge: bool = False):
        if merge and self._doc_id in self._store:
            self._store[self._doc_id].update(deepcopy(data))
        else:
            self._store[self._doc_id] = deepcopy(data)

    def create(self, data):
        self.set(data)

    def update(self, patch: dict, option=None):
        if self._doc_id not in self._store:
            raise KeyError(f"Document {self._doc_id} not found")
        self._store[self._doc_id].update(deepcopy(patch))

    def delete(self):
        self._store.pop(self._doc_id, None)


class FakeCollectionRef:
    def __init__(self, store: dict[str, dict], filters: list[tuple[str, str, object]] | None = None):
        self._store = store
        self._filters = filters or []

    def document(self, doc_id: str):
        return FakeDocumentRef(self._store, doc_id)

    def where(self, field: str, op: str, value: object):
        return FakeCollectionRef(self._store, [*self._filters, (field, op, value)])

    def stream(self):
        for doc_id, data in list(self._store.items()):
            matched = True
            for field, op, value in self._filters:
                if op == "==" and data.get(field) != value:
                    matched = False
                    break
            if matched:
                yield FakeDocSnapshot(doc_id, data)


class FakeFirestore:
    def __init__(self):
        self.collections: dict[str, dict[str, dict]] = {}

    def write_option(self, **kwargs):
        return kwargs

    def get_all(self, refs):
        return [r.get() for r in reversed(refs)]

    def delete(self, ref, option=None):
        ref.delete()

    def batch(self):
        return self

    def commit(self):
        pass

    def create(self, ref, data):
        from google.api_core.exceptions import AlreadyExists
        if ref.get().exists:
            raise AlreadyExists("Duplicate")
        ref.create(data)

    def set(self, ref, data):
        ref.set(data)

    def update(self, ref, data, option=None):
        ref.update(data)

    def collection(self, name: str):
        if name not in self.collections:
            self.collections[name] = {}
        return FakeCollectionRef(self.collections[name])


class FakeUserRecord:
    def __init__(self, uid: str, email: str, display_name: str, disabled: bool = False):
        self.uid = uid
        self.email = email
        self.display_name = display_name
        self.disabled = disabled


class FakeAuth:
    TOKENS = {
        "token-manager": {"uid": "mgr-1", "email": "pmknexasolutions@gmail.com", "name": "Manager"},
        "token-admin-2": {"uid": "mem-4", "email": "23341a4290@gmrit.edu.in", "name": "Pravalika"},
        "token-member-1": {"uid": "mem-1", "email": "23341a05j9@gmrit.edu.in", "name": "Harshini"},
        "token-member-2": {"uid": "mem-2", "email": "23341a05m7@gmrit.edu.in", "name": "Sohinie"},
        "token-new-user": {"uid": "mem-new", "email": "newbie@dailyflow.app", "name": "Newbie"},
    }

    def __init__(self):
        self.users: dict[str, FakeUserRecord] = {}
        self.revoked = set()

    def revoke_refresh_tokens(self, uid):
        self.revoked.add(uid)

    def delete_user(self, uid):
        self.users.pop(uid)

    def verify_id_token(self, token: str, check_revoked=False):
        if token not in FakeAuth.TOKENS:
            raise ValueError("Invalid token")
        return FakeAuth.TOKENS[token]

    def create_user(self, email: str, password: str, display_name: str = "", disabled: bool = False):
        uid = f"created-{len(self.users) + 1}"
        rec = FakeUserRecord(uid=uid, email=email, display_name=display_name, disabled=disabled)
        self.users[uid] = rec
        return rec

    def update_user(self, uid: str, **kwargs):
        rec = self.users.setdefault(uid, FakeUserRecord(uid=uid, email="", display_name=""))
        if "email" in kwargs:
            rec.email = kwargs["email"]
        if "display_name" in kwargs:
            rec.display_name = kwargs["display_name"]
        if "disabled" in kwargs:
            rec.disabled = kwargs["disabled"]
        return rec


@pytest.fixture()
def client():
    fake_db = FakeFirestore()
    fake_auth = FakeAuth()
    firebase_service._db = fake_db
    firebase_service._auth = fake_auth

    # Seed Admin 1 (Manager) + 15 members (with mem-4 Pravalika as Admin 2)
    fake_db.collection("users").document("mgr-1").set(
        {
            "uid": "mgr-1",
            "name": "Manager",
            "email": "pmknexasolutions@gmail.com",
            "role": "admin",
            "createdAt": "2026-01-01T00:00:00+00:00",
            "isActive": True,
        }
    )
    fake_auth.users["mgr-1"] = FakeUserRecord("mgr-1", "pmknexasolutions@gmail.com", "Manager")
    for idx in range(1, 16):
        uid = f"mem-{idx}"
        role = "admin" if idx == 4 else "member"
        name = "Pravalika" if idx == 4 else f"Member {idx}"
        email = "23341a4290@gmrit.edu.in" if idx == 4 else f"member{idx}@gmrit.edu.in"
        fake_db.collection("users").document(uid).set(
            {
                "uid": uid,
                "name": name,
                "email": email,
                "role": role,
                "createdAt": "2026-01-01T00:00:00+00:00",
                "isActive": True,
            }
        )
        fake_auth.users[uid] = FakeUserRecord(uid, email, name)

    app = create_app(init_firebase=False)
    app.config["TESTING"] = True
    with app.test_client() as test_client:
        yield test_client


def auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.get_json()["status"] == "ok"


def test_public_register_never_grants_manager_role(client):
    res = client.post(
        "/api/auth/register",
        headers=auth_header("token-new-user"),
        json={"name": "New Member", "role": "manager"},
    )
    assert res.status_code == 201
    user = res.get_json()["user"]
    assert user["role"] == "member"
    assert user["uid"] == "mem-new"


def test_rbac_blocks_member_from_assigning_or_reading_manager_dashboard(client):
    future_date = (datetime.now(timezone.utc).date() + timedelta(days=2)).isoformat()
    res = client.post(
        "/api/tasks",
        headers=auth_header("token-member-1"),
        json={
            "title": "Unauthorized Task",
            "description": "Should fail",
            "assignedTo": "mem-1",
            "dueDate": future_date,
            "priority": "High",
        },
    )
    assert res.status_code == 403

    dash_res = client.get("/api/dashboard/manager", headers=auth_header("token-member-1"))
    assert dash_res.status_code == 403


def test_full_manager_assign_and_member_update_flow(client):
    today = datetime.now(timezone.utc).date()
    future_date = (today + timedelta(days=2)).isoformat()
    past_date = (today - timedelta(days=2)).isoformat()

    # Manager assigns task 1 to mem-1
    create_res = client.post(
        "/api/tasks",
        headers=auth_header("token-manager"),
        json={
            "title": "Develop Login Page",
            "description": "Implement Firebase login form and validation.",
            "assignedTo": "mem-1",
            "assignedDate": str(today),
            "dueDate": future_date,
            "priority": "High",
            "instructions": "Include error handling.",
        },
    )
    assert create_res.status_code == 201
    task1 = create_res.get_json()["task"]
    assert task1["status"] == "Pending"
    assert task1["progress"] == 0

    # Manager assigns overdue task 2 to mem-2
    overdue_res = client.post(
        "/api/tasks",
        headers=auth_header("token-manager"),
        json={
            "title": "Overdue Report",
            "description": "Prepare summary.",
            "assignedTo": "mem-2",
            "assignedDate": str(today - timedelta(days=4)),
            "dueDate": past_date,
            "priority": "Medium",
        },
    )
    assert overdue_res.status_code == 201
    assert overdue_res.get_json()["task"]["isOverdue"] is True

    # Member 2 cannot view or update Member 1's task
    forbidden_view = client.get(
        f"/api/tasks/{task1['taskId']}", headers=auth_header("token-member-2")
    )
    assert forbidden_view.status_code == 403

    forbidden_update = client.post(
        f"/api/tasks/{task1['taskId']}/updates",
        headers=auth_header("token-member-2"),
        json={"status": "Processing", "progress": 50, "explanation": "Hijack"},
    )
    assert forbidden_update.status_code == 403

    # Member 1 submits multiple updates
    upd1 = client.post(
        f"/api/tasks/{task1['taskId']}/updates",
        headers=auth_header("token-member-1"),
        json={
            "status": "Processing",
            "progress": 60,
            "explanation": "Completed login UI and form validation. Working on API integration.",
            "blockers": "Waiting on staging URL",
        },
    )
    assert upd1.status_code == 201
    assert upd1.get_json()["task"]["progress"] == 60
    assert upd1.get_json()["task"]["status"] == "Processing"

    upd2 = client.post(
        f"/api/tasks/{task1['taskId']}/updates",
        headers=auth_header("token-member-1"),
        json={
            "status": "Completed",
            "progress": 100,
            "explanation": "Connected Firebase token verification and verified login flow.",
            "blockers": "",
        },
    )
    assert upd2.status_code == 201
    assert upd2.get_json()["task"]["status"] == "Completed"

    # Manager adds feedback
    fb_res = client.post(
        f"/api/tasks/{task1['taskId']}/feedback",
        headers=auth_header("token-manager"),
        json={"comment": "Great turnaround on the login page!"},
    )
    assert fb_res.status_code == 201

    # Verify history and feedback on task detail
    detail_res = client.get(
        f"/api/tasks/{task1['taskId']}", headers=auth_header("token-member-1")
    )
    assert detail_res.status_code == 200
    detail = detail_res.get_json()
    assert len(detail["updates"]) == 2
    assert len(detail["feedback"]) == 1

    # Verify Manager Dashboard aggregates 14 non-admin members & tasks accurately
    mgr_dash = client.get("/api/dashboard/manager", headers=auth_header("token-manager"))
    assert mgr_dash.status_code == 200
    summary = mgr_dash.get_json()["summary"]
    assert summary["totalMembers"] == 14
    assert summary["totalUsers"] == 16
    assert summary["totalTasks"] == 2
    assert summary["completedTasks"] == 1
    assert summary["pendingTasks"] == 1
    assert summary["overdueTasks"] == 1

    # Verify Member Dashboard shows only mem-1's tasks
    mem_dash = client.get("/api/dashboard/member", headers=auth_header("token-member-1"))
    assert mem_dash.status_code == 200
    assert mem_dash.get_json()["summary"]["totalTasks"] == 1
    assert mem_dash.get_json()["summary"]["completedTasks"] == 1

    # Manager deletes task
    del_res = client.delete(
        f"/api/tasks/{task1['taskId']}", headers=auth_header("token-manager")
    )
    assert del_res.status_code == 200


def test_dual_admins_user_management_and_reports(client):
    today = datetime.now(timezone.utc).date().isoformat()

    # Admin 2 (Pravalika) has equal admin permissions: can create a new member & assign task
    create_member = client.post(
        "/api/members",
        headers=auth_header("token-admin-2"),
        json={
            "name": "Kiran",
            "email": "kiran@gmrit.edu.in",
            "password": "Password123!",
            "role": "member",
        },
    )
    assert create_member.status_code == 201
    new_uid = create_member.get_json()["member"]["uid"]

    # Assign task as Admin 2
    task_res = client.post(
        "/api/tasks",
        headers=auth_header("token-admin-2"),
        json={
            "title": "Daily Standup Notes",
            "description": "Summarize today's progress.",
            "assignedTo": new_uid,
            "assignedDate": today,
            "dueDate": today,
            "priority": "Medium",
        },
    )
    assert task_res.status_code == 201

    # Admin 1 updates the new user's email & name consistently without duplicating
    upd_user = client.put(
        f"/api/members/{new_uid}",
        headers=auth_header("token-manager"),
        json={"name": "Kiran Kumar", "email": "kiran.kumar@gmrit.edu.in"},
    )
    assert upd_user.status_code == 200
    assert upd_user.get_json()["member"]["email"] == "kiran.kumar@gmrit.edu.in"
    assert firebase_service.get_task(task_res.get_json()["task"]["taskId"])["assignedToName"] == "Kiran Kumar"

    # Both admins can view daily, weekly, and monthly reports
    for period in ("daily", "weekly", "monthly"):
        rep = client.get(
            f"/api/dashboard/reports?period={period}&date={today}",
            headers=auth_header("token-admin-2"),
        )
        assert rep.status_code == 200
        body = rep.get_json()
        assert body["period"] == period
        assert body["summary"]["tasksAssigned"] >= 1

    # Members cannot access reports or user management
    assert client.get("/api/dashboard/reports", headers=auth_header("token-member-1")).status_code == 403
    assert client.post(
        "/api/members",
        headers=auth_header("token-member-1"),
        json={"name": "X", "email": "x@gmrit.edu.in", "password": "Password123"},
    ).status_code == 403


def test_member_isolation_and_assigned_task_visibility(client):
    today = datetime.now(timezone.utc).date().isoformat()

    # Admin assigns a task to mem-1
    assign_res = client.post(
        "/api/tasks",
        headers=auth_header("token-manager"),
        json={
            "title": "Member 1 Private Task",
            "description": "Only mem-1 should see this task.",
            "assignedTo": "mem-1",
            "assignedDate": today,
            "dueDate": today,
            "priority": "High",
        },
    )
    assert assign_res.status_code == 201
    task_id = assign_res.get_json()["task"]["taskId"]

    # Assigned member (mem-1) sees the task in both /api/tasks and /api/dashboard/member
    mem1_tasks = client.get("/api/tasks", headers=auth_header("token-member-1")).get_json()["tasks"]
    assert len(mem1_tasks) == 1
    assert mem1_tasks[0]["taskId"] == task_id

    mem1_dash = client.get("/api/dashboard/member", headers=auth_header("token-member-1")).get_json()
    assert len(mem1_dash["tasks"]) == 1
    assert mem1_dash["tasks"][0]["taskId"] == task_id

    # Other member (mem-2) sees zero tasks (even when attempting ?memberId=mem-1)
    mem2_tasks = client.get(
        "/api/tasks?memberId=mem-1", headers=auth_header("token-member-2")
    ).get_json()["tasks"]
    assert mem2_tasks == []

    mem2_dash = client.get("/api/dashboard/member", headers=auth_header("token-member-2")).get_json()
    assert mem2_dash["tasks"] == []

    # Other member (mem-2) gets 403 on mem-1's task, updates, feedback, member list, and mem-1 profile
    assert client.get(f"/api/tasks/{task_id}", headers=auth_header("token-member-2")).status_code == 403
    assert client.get(f"/api/tasks/{task_id}/updates", headers=auth_header("token-member-2")).status_code == 403
    assert client.get(f"/api/tasks/{task_id}/feedback", headers=auth_header("token-member-2")).status_code == 403
    assert client.get("/api/members", headers=auth_header("token-member-2")).status_code == 403
    assert client.get("/api/members/mem-1", headers=auth_header("token-member-2")).status_code == 403


def test_attendance_privacy_and_corrections(client):
    url = "/api/attendance/2026-01-11"
    month = "/api/attendance?month=2026-01"
    admin = {"Authorization": "Bearer token-manager"}
    member = {"Authorization": "Bearer token-member-1"}
    marks = {"mem-1": "Present", "mem-2": "Absent", "mgr-1": "Half day"}
    data = dict(version=0, changes=marks)
    assert client.put(url, json=data).status_code == 401
    assert client.put(url, headers=member, json=data).status_code == 403
    assert client.put(url, headers=admin, json=data).status_code == 200
    assert client.put(url, headers=admin, json=data).status_code == 409
    own = client.get(month + "&uid=mem-2", headers=member).json
    assert [p["uid"] for p in own["people"]] == ["mem-1"]
    assert own["days"] == {"2026-01-11": {"marks": {"mem-1": "Present"}}}
    edit = dict(version=1, changes={"mem-1": "Unmarked", "mem-2": "On leave"})
    result = client.put(url, headers=admin, json=edit)
    assert result.json["marks"] == {"mem-2": "On leave", "mgr-1": "Half day"}
    assert client.get(month, headers=member).json["days"] == {}
    assert len(client.get(month, headers=admin).json["people"]) == 16


def test_attendance_validation(client):
    admin = {"Authorization": "Bearer token-manager"}
    url = "/api/attendance/2026-01-11"
    users = firebase_service.db.collection("users")
    users.document("mem-2").update({"isActive": False})
    for changes in ({"mem-2": "Present"}, {"mem-1": "Invalid"}, {"unknown": "Present"}):
        assert client.put(url, headers=admin, json=dict(version=0, changes=changes)).status_code == 400
    data = dict(version=0, changes={"mem-1": "Present"})
    for day in ("9999-12-31", "2026-02-30"):
        assert client.put("/api/attendance/" + day, headers=admin, json=data).status_code == 400
    users.document("mgr-1").update({"role": "manager"})
    assert client.put(url, headers=admin, json=data).status_code == 403


def test_people_and_attendance_directory(client):
    users = firebase_service.db.collection("users")
    users.document("mem-1").update({"name": "Prasana (Manager)"})
    users.document("mem-2").update({"name": "Prasana", "role": "manager"})
    admin = {"Authorization": "Bearer token-manager"}
    for url, key in [("/api/members?includeAdmins=true", "members"),
                     ("/api/attendance?month=2026-01", "people")]:
        rows = client.get(url, headers=admin).json[key]
        ids = {p["uid"] for p in rows}
        assert "mgr-1" in ids and not {"mem-1", "mem-2"} & ids
    assert users.document("mem-1").get().get("isActive")

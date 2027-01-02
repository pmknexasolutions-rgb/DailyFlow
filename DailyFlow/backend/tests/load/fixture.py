"""Never initialize Firebase or contact external services, even when credentials exist."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))
from run_all_tests import isolate

isolate(fixture_listener="--serve" in sys.argv)
from app import create_app
from app.services import claims, mail, routing
from app.routes import company, workspace, members, teams as team_routes
from app.services.cache import clear_all_caches
from app.services.firebase_service import firebase_service as fs
from fake_store import FakeAuth, FakeFirestore
from workflow import ROLES, DAY, DUE


def build():
    db = FakeFirestore()
    clear_all_caches()
    manager = "u145@example.invalid"
    company.MANAGER = routing.MANAGER = workspace.MANAGER = claims.MANAGER = manager
    members.MANAGER = team_routes.MANAGER = manager
    company.send_notification = mail.send_notification = lambda *args: "Submitted"
    users = {}

    def put(collection, key, **data):
        db.collection(collection).document(key).set(data)

    for i, role in enumerate(ROLES):
        uid = f"u{i}"
        users[uid] = dict(uid=uid, email=uid + "@example.invalid", name=f"Person {i}",
                          role="admin" if role == "admin" else "member", isActive=True)
        put("users", uid, **users[uid])
        if role == "admin":
            put("accounting", f"inv-{i}", kind="invoice", title="Services", by=uid, amount=100000000,
                date=DAY, due=DUE, createdAt=DAY, payments=[], client="Example", number=str(i))
            continue
        for n in range(3):
            task = f"t{i}" if n == 0 else f"t{i}-{n}"
            put("tasks", task, taskId=task, title="Review design", description="Check brief",
                assignedTo=uid, assignedToName=users[uid]["name"], assignedBy="u145",
                assignedDate=DAY, dueDate=DUE, priority="Medium", progress=30, status="Processing",
                createdAt=DAY, updatedAt=DAY, projectId=f"p{i%10}", teamId=f"g{i%10}")
        put("task_updates", uid, taskId=f"t{i}", memberId=uid, submittedAt=DAY, progress=30,
            explanation="Draft prepared")
        if i < 20:
            put("leave_requests", f"{i:032x}", uid=uid, name=users[uid]["name"], kind="Leave",
                start=DUE, end=DUE, out="", back="", reason="Holiday", email=users[uid]["email"],
                status="Pending", createdAt=DAY, requestMail="Submitted")
    teams = []
    for n in range(10):
        ids = [f"u{i}" for i in range(n, 145, 10)]
        teams.append(dict(id=f"g{n}", name=f"Team {n}", memberIds=ids,
                          pending=[], leaderId=next(uid for uid in ids if int(uid[1:]) >= 135)))
        put("projects", f"p{n}", teamId=f"g{n}", title="Launch", memberIds=ids)
        put("project_documents", f"d{n}", projectId=f"p{n}", chunks=[str(n)],
            name="brief.pdf", size=8192, ext="pdf")
        put("project_file_parts", str(n), data=b"%PDF-" + b"x" * 8187)
    put("organization", "teams", teams=teams, version=1)
    fs._db, fs._auth = db, FakeAuth(users)
    app = create_app(init_firebase=False, test_config={"TESTING": True})
    return app, db

"""Team membership is authoritative here. Projects never grant team membership."""

from datetime import date
from uuid import uuid4
from flask import Blueprint, g, request, abort
from google.api_core.exceptions import AlreadyExists, FailedPrecondition
from app.middleware.auth_middleware import require_auth, require_admin
from app.services.firebase_service import (
    firebase_service as fs,
    is_admin_role,
    VALID_PRIORITIES,
    utc_now_iso,
)

teams = Blueprint("teams", __name__)
DEFAULTS = {
    "marketing": (
        "Digital Marketing Team",
        ["Abhishit", "Harshini", "Pravallika", "Sohini"],
    ),
    "civil": ("Civil Team", ["Hanisha", "Durga Prasad"]),
    "anvek": ("Anvek Team", ["Anvek", "Akhila", "Ramya"]),
    "rahul": ("Rahul Team", ["Rahul", "Pavan"]),
    "harikrishna": ("Harikrishna Team", ["Harikrishna", "Siri"]),
}


def ref(collection, key):
    return fs.db.collection(collection).document(key)


def roster():
    snap = ref("organization", "teams").get()
    if snap.exists:
        return snap.to_dict()
    return {
        "version": 0,
        "teams": [
            dict(id=k, name=n, pending=p, memberIds=[], leaderId="")
            for k, (n, p) in DEFAULTS.items()
        ],
    }


def led_team():
    user = g.current_user
    uid = user["uid"]
    if not active(user):
        return None
    return next((t for t in roster()["teams"]
                 if t.get("leaderId") == uid and uid in t["memberIds"]), None)


def admin():
    return is_admin_role(g.current_user["role"])


def active(u):
    return u and u.get("isActive", True) and not u.get("removedAt")


def mean(values):
    return sum(values) / len(values) if values else 0


def metrics(people, tasks):
    by_id = {t["taskId"]: t for t in tasks}
    scores = {}
    for uid in people:
        mine = [t["progress"] for t in by_id.values() if t["assignedTo"] == uid]
        scores[uid] = mean(mine)
    return dict(
        progress=round(mean(list(scores.values())), 2),
        scores={k: round(v, 2) for k, v in scores.items()},
        counts={
            s: sum(t["status"] == s for t in by_id.values())
            for s in ["Pending", "Processing", "Completed"]
        },
    )


def scoped(collection, tid):
    return [
        dict(d.to_dict(), id=d.id)
        for d in fs.db.collection(collection).where("teamId", "==", tid).stream()
    ]


@teams.get("/teams")
@require_auth
def overview():
    r = roster()
    uid = g.current_user["uid"]
    users = (
        {u["uid"]: u for u in fs.list_members(include_admins=True)} if admin() else {}
    )
    # Suggestions require explicit admin review before they grant access.
    aliases = {
        "Abhishit": "Abhishith",
        "Sohini": "Sohinie",
        "Pravallika": "Pravalika",
        "Durga Prasad": "Durgaprasad",
        "Ramya": "Poojitha Ramya",
        "Pavan": "Pavankumar",
        "Siri": "Sireesha",
    }
    result = []
    for team in r["teams"]:
        ids = team["memberIds"]
        if not admin() and uid not in ids:
            continue
        if not admin():
            users = {i: fs.get_user(i) for i in ids}
        people = {i: users[i]["name"] for i in ids if active(users.get(i))}
        projects = scoped("projects", team["id"])
        lead = team.get("leaderId") == uid and uid in people
        tasks = scoped("tasks", team["id"]) if projects or lead else []
        visible = []
        for p in projects:
            work = [
                t
                for t in tasks
                if t.get("projectId") == p["id"]
                and t["assignedTo"] in people
                and t["assignedTo"] in p["memberIds"]
            ]
            visible.extend(work)
            p.update(metrics(people, work))
            work_members = p["memberIds"]
            allowed = admin() or uid in p["memberIds"]
            p["documents"] = [
                dict(id=d.id, name=d.get("name"), size=d.get("size"))
                for d in fs.db.collection("project_documents")
                .where("projectId", "==", p["id"])
                .stream()
            ]
            if allowed:
                p["tasks"] = ([t for t in tasks if t.get("projectId") == p["id"]]
                              if admin() else [t for t in work if t["assignedTo"] == uid])
            else:
                for k in list(p):
                    if k not in ("title", "id", "progress", "scores", "counts", "documents"):
                        del p[k]
            if team.get("leaderId") == uid:
                p["assignableIds"] = [i for i in work_members if i in people]
            p["allowed"] = allowed
        updates = [
            dict(
                taskId=t["taskId"],
                memberId=t["assignedTo"],
                progress=t["progress"],
                at=t["lastSubmission"],
            )
            for t in visible
            if t.get("lastSubmission")
        ]
        result.append(
            {
                **team,
                "suggestions": (
                    {
                        n: [
                            i
                            for i, u in users.items()
                            if active(u)
                            and u.get("name", "").casefold()
                            in (n.casefold(), aliases.get(n, n).casefold())
                        ]
                        for n in team["pending"]
                    }
                    if admin()
                    else {}
                ),
                "pending": team["pending"] if admin() else [],
                "canAssign": lead,
                "delegated": [
                    {k:t.get(k) for k in ("taskId","assignedTo","title","status","dueDate","projectId")}
                    for t in tasks if t.get("assignedBy") == uid and t.get("assignedTo") in people
                ] if lead else [],
                "people": people,
                "projects": projects,
                **metrics(people, visible),
                "recent": sorted(updates, key=lambda u: u["at"], reverse=True)[:8],
            }
        )
    return dict(
        teams=result,
        version=r["version"],
        users=[
            {k: u.get(k) for k in ("name", "uid", "email", "role")}
            for u in users.values()
            if admin() and active(u)
        ],
    )


def valid_ids(ids):
    return (
        isinstance(ids, list)
        and all(isinstance(i, str) and i and "/" not in i for i in ids)
        and len(ids) == len(set(ids))
    )


@teams.post("/teams")
@teams.put("/teams/<tid>")
@require_admin
def save_team(tid=None):
    b = request.get_json()
    doc = ref("organization", "teams")
    snap = doc.get()
    r = snap.to_dict() if snap.exists else roster()
    if b.get("version") != r["version"]:
        return {"error": "Roster changed. Reload and try again."}, 409
    name = str(b.get("name") or "").strip()
    ids = b.get("memberIds", [])
    leader = b.get("leaderId", "")
    others = [t for t in r["teams"] if t["id"] != tid]
    old = next((t for t in r["teams"] if t["id"] == tid), None)
    if tid and not old:
        abort(404)
    if (
        not name
        or not valid_ids(ids)
        or (leader and leader not in ids)
        or any(
            t["name"].casefold() == name.casefold()
            or set(ids).intersection(t["memberIds"])
            for t in others
        )
    ):
        return {"error": "Check team name, unique membership and leader."}, 400
    previous = (old or {}).get("memberIds", [])
    if any(not active(fs.get_user(i)) for i in ids if i not in previous or i == leader):
        return {"error": "Choose active accounts."}, 400
    removed = set(previous) - set(ids)
    if removed and any(
        t.get("assignedTo") in removed
        and t.get("progress") != 100
        and active(fs.get_user(t["assignedTo"]))
        for t in scoped("tasks", tid)
    ):
        return {
            "error": "Reassign unfinished project tasks before removing a member."
        }, 409
    pending = [n for n in (old or {}).get("pending", []) if n in b.get("pending", [])]
    item = dict(
        id=tid or uuid4().hex,
        name=name,
        memberIds=ids,
        leaderId=leader,
        pending=pending,
    )
    if old:
        old.update(item)
    else:
        r["teams"].append(item)
    r["version"] += 1
    try:
        if snap.exists:
            doc.update(r, option=fs.db.write_option(last_update_time=snap.update_time))
        else:
            doc.create(r)
    except (AlreadyExists, FailedPrecondition):
        return {"error": "Roster changed. Refresh and retry."}, 409
    return item


def dates_ok(start, end):
    try:
        return date.fromisoformat(start) <= date.fromisoformat(end)
    except (TypeError, ValueError):
        return False


@teams.post("/projects")
@teams.put("/projects/<pid>")
@require_admin
def save_project(pid=None):
    b = request.get_json()
    team = next((t for t in roster()["teams"] if t["id"] == b.get("teamId")), None)
    ids = b.get("memberIds")
    if (
        not team
        or not ids
        or not valid_ids(ids)
        or not set(ids) <= set(team["memberIds"])
        or any(not active(fs.get_user(i)) for i in ids)
    ):
        return {"error": "Select active members of the target team."}, 400
    p = {
        k: str(b.get(k) or "").strip()
        for k in ("teamId", "title", "description", "startDate", "endDate", "priority")
    }
    if (
        not p["title"]
        or p["priority"] not in VALID_PRIORITIES
        or not dates_ok(p["startDate"], p["endDate"])
    ):
        return {"error": "Check the project title, dates and priority."}, 400
    if pid:
        old = ref("projects", pid).get().to_dict()
        if not old or old["teamId"] != p["teamId"]:
            abort(404)
        if any(
            t.get("projectId") == pid
            and t["assignedTo"] not in ids
            and t["progress"] < 100
            and active(fs.get_user(t["assignedTo"]))
            for t in scoped("tasks", p["teamId"])
        ):
            return {"error": "Reassign open tasks first."}, 409
    else:
        pid = uuid4().hex
    p.update(memberIds=ids, updatedAt=utc_now_iso())
    ref("projects", pid).set(p, merge=True)
    return dict(p, id=pid), 200


def bind_project(body, old=None):
    data = {**(old or {}), **body}
    pid = data.get("projectId", "")
    body.update(teamId="", projectId="")
    if not pid:
        return
    if not isinstance(pid, str) or "/" in pid:
        return "Invalid project"
    project = ref("projects", pid).get().to_dict()
    if not project:
        return "Unknown project"
    team = next((t for t in roster()["teams"] if t["id"] == project["teamId"]), None)
    if (
        not team
        or data["assignedTo"] not in team["memberIds"]
        or data["assignedTo"] not in project["memberIds"]
    ):
        return "Assign this task to a project member."
    if not dates_ok(data.get("assignedDate"), data.get("dueDate")):
        return "Check task start and due dates."
    body.update(teamId=team["id"], projectId=pid)


@teams.delete("/members/<uid>")
@require_admin
def remove_user(uid):
    if uid == g.current_user["uid"]:
        return {"error": "You cannot remove yourself."}, 400
    if not fs.get_user(uid):
        abort(404)
    permanent = request.args.get("permanent") == "true"
    if permanent:
        if request.headers.get("X-Confirm-Delete") != uid:
            return {"error": "Confirm permanent deletion."}, 400
        if (
            any(uid in t["memberIds"] for t in roster()["teams"])
            or any(
                uid in d.to_dict()["memberIds"]
                for d in fs.db.collection("projects").stream()
            )
            or any(
                next(fs.db.collection(c).where(k, "==", uid).stream(), None)
                for c, k in [
                    ("tasks", "assignedTo"),
                    ("tasks", "assignedBy"),
                    ("feedback", "managerId"),
                    ("feedback", "memberId"),
                    ("task_updates", "memberId"),
                    ("project_documents", "uploadedBy"),
                ]
            )
        ):
            return {
                "error": "This user has history or assignments. Use Archive instead."
            }, 409
    fs.update_user_by_admin(uid, {"isActive": False})
    doc = ref("users", uid)
    doc.update({"removedAt": utc_now_iso()})
    if permanent:
        fs.auth.delete_user(uid)
        doc.delete()
    return {"deleted": permanent}


@teams.delete("/projects/<pid>")
@require_auth
def delete_project(pid):
    """Delete only the project contents reviewed by an administrator."""
    if g.current_user.get("role") != "admin":
        return {"error": "Only admins can delete projects."}, 403
    project = ref("projects", pid).get()
    if not project.exists:
        abort(404)
    body = request.get_json(silent=True) or {}
    if not isinstance(body, dict) or body.get("confirm") != pid:
        return {"error": "Confirm project deletion."}, 400

    def linked(collection):
        return list(fs.db.collection(collection).where("projectId", "==", pid).stream())

    tasks = linked("tasks")
    files = linked("project_documents")
    for key, docs in (("taskIds", tasks), ("fileIds", files)):
        if not valid_ids(body.get(key)) or set(body[key]) != {d.id for d in docs}:
            return {"error": "Project contents changed. Refresh and review again."}, 409
    if any("path" in d.to_dict() for d in files):
        return {"error": "Remove legacy storage files individually before deleting."}, 409
    pending = [("projects", project)]
    for task in tasks:
        pending.append(("tasks", task))
        for collection in ("task_updates", "feedback"):
            items = fs.db.collection(collection).where("taskId", "==", task.id).stream()
            pending.extend((collection, item) for item in items)
    chunks = []
    for doc in files:
        pending.append(("project_documents", doc))
        chunks.extend(doc.to_dict().get("chunks", []))
    drives = [d.to_dict() for d in files if d.to_dict().get("driveId")]
    if (len(pending) + len(chunks) + len(drives) > 500
            or sum(d.get("size") for d in files if d.to_dict().get("chunks")) > 8 * 1024**2):
        return {"error": "Remove some tasks or shared files first, then retry."}, 409
    batch = fs.db.batch()
    for meta in drives:
        queue_trash(batch, meta)
    for collection, snap in pending:
        batch.delete(ref(collection, snap.id),
                     option=fs.db.write_option(last_update_time=snap.update_time))
    for key in chunks:
        batch.delete(ref("project_file_parts", key))
    batch.commit()
    return {"deleted": True}


def queue_trash(batch, meta):
    if meta.get("driveId"):
        batch.set(ref("drive_trash", meta["driveId"]), {"digest": meta["digest"]})

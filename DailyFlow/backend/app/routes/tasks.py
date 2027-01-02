import json
from hashlib import sha256
from flask import Blueprint, abort, g, jsonify, request

from app.middleware.auth_middleware import require_auth, require_manager
from app.services.firebase_service import (
    VALID_PRIORITIES,
    VALID_STATUSES,
    firebase_service,
    is_admin_role,
)

from app.routes.teams import active, bind_project, dates_ok, led_team
from app.services.cache import invalidate_task_views
from app.services.firebase_service import utc_now_iso


def status_for(progress):
    return "Completed" if progress == 100 else "Processing" if progress else "Pending"


tasks_bp = Blueprint("tasks", __name__)


def _can_access_task(user: dict, task: dict) -> bool:
    if is_admin_role(user.get("role")):
        return True
    return task.get("assignedTo") == user.get("uid")


def submission_batch(body, scope):
    """Optionally reserve a client reference atomically with its writes."""
    batch = firebase_service.db.batch()
    if "requestId" in body:
        key = body["requestId"]
        if not isinstance(key, str) or not key.strip() or len(key) > 64:
            abort(400)
        digest = sha256(json.dumps([g.current_user["uid"], scope, key]).encode()).hexdigest()
        batch.create(firebase_service.db.collection("task_requests").document(digest), {"at": utc_now_iso()})
    return batch


def visible_history(rows):
    if is_admin_role(g.current_user["role"]):
        return rows
    return [row for row in rows if row.get("memberId") == g.current_user["uid"]]


@tasks_bp.route("", methods=["POST"])
@require_auth
def create_task():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return {"error": "Invalid assignment."}, 400
    if not is_admin_role(g.current_user.get("role")):
        return delegate(body)
    return manager_task(body)


def delegate(body):
    team = led_team()
    if not team or body.get("teamId", team["id"]) != team["id"]:
        return {"error": "Only the current team lead can assign this work."}, 403
    rows = body.get("assignments", [body])
    if not isinstance(rows, list) or not 1 <= len(rows) <= 50:
        return {"error": "Provide between 1 and 50 tasks."}, 400
    # Batch-fetch unique assignee profiles once (eliminates up to 100 N+1 Firestore reads)
    if any(not isinstance(r, dict) or r.get("assignedTo") not in team["memberIds"] for r in rows):
        return {"error": "Select members of your own team."}, 403
    assignees = firebase_service.get_users_batch([r["assignedTo"] for r in rows], use_cache=False)
    pending = []
    for row in rows:
        if not isinstance(row, dict) or row.get("teamId", team["id"]) != team["id"]:
            return {"error": "Invalid team assignment."}, 403
        uid = row.get("assignedTo")
        assignee = assignees.get(uid)
        if uid not in team["memberIds"] or not active(assignee):
            return {"error": "Select an active member of your own team."}, 403
        task = {k:row.get(k,"") for k in ("title","description","instructions","projectId")}
        task.update(assignedTo=uid, priority=row.get("priority","Medium"),
                    assignedDate=row.get("assignedDate") or utc_now_iso()[:10], dueDate=row.get("dueDate"))
        if (not all(isinstance(v,str) and len(v)<=5000 for v in task.values())
                or not task["title"].strip() or not task["description"].strip()
                or task["priority"] not in VALID_PRIORITIES
                or not dates_ok(task["assignedDate"],task["dueDate"])):
            return {"error":"Check each task title, description, priority and dates."}, 400
        error = bind_project(task)
        if error or (task["projectId"] and task["teamId"] != team["id"]):
            return {"error": "Choose a project in your team and a member assigned to it."}, 403
        task["teamId"] = team["id"]
        pending.append((task, assignee.get("name", "")))
    batch = submission_batch(body, "create")
    tasks = [
        firebase_service.create_task(task, g.current_user["uid"], batch=batch, assignee_name=name)
        for task, name in pending
    ]
    batch.commit()
    invalidate_task_views([t["assignedTo"] for t in tasks], team_id=team["id"])
    return ({"tasks":tasks} if "assignments" in body else {"task":tasks[0]}), 201


def valid_fields(body):
    fields = ("title", "description", "instructions", "assignedTo", "assignedDate",
              "dueDate", "priority", "status", "projectId", "explanation", "blockers", "comment")
    return isinstance(body, dict) and all(
        isinstance(body[k], str) and len(body[k]) <= 5000 for k in fields if k in body
    )


def manager_task(body):
    if not valid_fields(body):
        abort(400)
    title = (body.get("title") or "").strip()
    description = (body.get("description") or "").strip()
    assigned_to = (body.get("assignedTo") or "").strip()
    due_date = (body.get("dueDate") or "").strip()
    priority = (body.get("priority") or "Medium").strip()

    if not title:
        return jsonify({"error": "Task title is required"}), 400
    if not description:
        return jsonify({"error": "Task description is required"}), 400
    if not assigned_to:
        return jsonify({"error": "Assigned member is required"}), 400
    if not due_date:
        return jsonify({"error": "Due date is required"}), 400
    if priority not in VALID_PRIORITIES:
        return jsonify({"error": "Priority must be Low, Medium, or High"}), 400

    member = firebase_service.get_user(assigned_to)
    if not member:
        return jsonify({"error": "Selected assignee is not a valid user"}), 400
    if not active(member):
        return jsonify({"error": "Selected team member is inactive"}), 400

    body["assignedTo"] = assigned_to
    error = bind_project(body)
    if error:
        return {"error": error}, 400
    batch = submission_batch(body, "create")
    task = firebase_service.create_task(
        body, manager_uid=g.current_user["uid"], assignee_name=member.get("name", ""), batch=batch
    )
    batch.commit()
    invalidate_task_views(task["assignedTo"], team_id=task.get("teamId") or None)
    return jsonify({"task": task}), 201


@tasks_bp.route("", methods=["GET"])
@require_auth
def list_tasks():
    """List tasks. Managers see all (with optional filters); members see only their own."""
    user = g.current_user
    status = request.args.get("status") or None
    priority = request.args.get("priority") or None
    date_filter = request.args.get("date") or None
    search = request.args.get("search") or None
    overdue_only = request.args.get("overdue", "").lower() == "true"

    if status and status not in VALID_STATUSES:
        return jsonify({"error": "Invalid status filter"}), 400
    if priority and priority not in VALID_PRIORITIES:
        return jsonify({"error": "Invalid priority filter"}), 400

    if is_admin_role(user.get("role")):
        assigned_to = request.args.get("memberId") or None
    else:
        assigned_to = user.get("uid")

    limit_raw = request.args.get("limit")
    offset_raw = request.args.get("offset", "0")
    limit = None
    offset = 0
    if limit_raw is not None or "offset" in request.args:
        try:
            limit = max(1, min(200, int(limit_raw if limit_raw is not None else 200)))
            offset = max(0, int(offset_raw))
        except ValueError:
            return jsonify({"error": "Invalid pagination parameters"}), 400

    all_matching = firebase_service.list_tasks(
        assigned_to=assigned_to,
        status=status,
        priority=priority,
        date_filter=date_filter,
        search=search,
        overdue_only=overdue_only,
    )
    if limit is not None:
        page = all_matching[offset : offset + limit]
        return jsonify({
            "tasks": page,
            "total": len(all_matching),
            "offset": offset,
            "limit": limit,
            "hasMore": offset + len(page) < len(all_matching),
        }), 200
    return jsonify({"tasks": all_matching}), 200


@tasks_bp.route("/<task_id>", methods=["GET"])
@require_auth
def get_task_detail(task_id: str):
    """Return task details along with progress history and manager feedback."""
    task = firebase_service.get_task(task_id)
    if not task:
        return jsonify({"error": "Task not found"}), 404
    if not _can_access_task(g.current_user, task):
        return jsonify({"error": "You do not have access to this task"}), 403

    updates = visible_history(firebase_service.list_task_updates(task_id))
    feedback = visible_history(firebase_service.list_task_feedback(task_id))
    return jsonify({"task": task, "updates": updates, "feedback": feedback}), 200


@tasks_bp.route("/<task_id>", methods=["PUT"])
@require_manager
def update_task(task_id: str):
    """Edit an existing task's details (manager only)."""
    body = request.get_json(silent=True)
    if not valid_fields(body):
        abort(400)

    if "priority" in body and body["priority"] not in VALID_PRIORITIES:
        return jsonify({"error": "Priority must be Low, Medium, or High"}), 400
    if "status" in body and body["status"] not in VALID_STATUSES:
        return (
            jsonify({"error": "Status must be Pending, Processing, or Completed"}),
            400,
        )
    if "progress" in body:
        if type(body["progress"]) is not int:
            return {"error": "Provide a whole number"}, 400
        try:
            prog = int(body["progress"])
        except (TypeError, ValueError):
            return (
                jsonify({"error": "Progress must be an integer between 0 and 100"}),
                400,
            )
        if not 0 <= prog <= 100:
            return jsonify({"error": "Progress must be between 0 and 100"}), 400
        body["progress"] = prog

    if "assignedTo" in body and body["assignedTo"]:
        member = firebase_service.get_user(body["assignedTo"])
        if not member:
            return jsonify({"error": "Selected assignee is not a valid user"}), 400
        if not active(member):
            return jsonify({"error": "Selected team member is inactive"}), 400

    snapshot = firebase_service.db.collection("tasks").document(task_id).get()
    old = snapshot.to_dict()
    if not old:
        return {"error": "Task not found"}, 404
    if "assignedTo" in body and not body["assignedTo"]:
        return {"error": "Choose an assignee"}, 400
    error = bind_project(body, old)
    if error:
        return {"error": error}, 400
    if "progress" in body or "status" in body:
        body["progress"] = body.get(
            "progress",
            {
                "Completed": 100,
                "Processing": max(1, min(99, old["progress"])),
                "Pending": 0,
            }[body.get("status", "Pending")],
        )
        body["status"] = status_for(body["progress"])
    updated = firebase_service.update_task(task_id, body, snapshot=snapshot)
    if not updated:
        return jsonify({"error": "Task not found"}), 404
    return jsonify({"task": updated}), 200


@tasks_bp.route("/<task_id>", methods=["DELETE"])
@require_manager
def delete_task(task_id: str):
    if g.current_user.get("role") != "admin":
        return jsonify(error="Only admins can delete tasks."), 403
    deleted = firebase_service.delete_task(task_id)
    if not deleted:
        return jsonify({"error": "Task not found"}), 404
    return jsonify({"message": "Task deleted successfully"}), 200


@tasks_bp.route("/<task_id>/updates", methods=["POST"])
@require_auth
def submit_task_update(task_id: str):
    """Submit a member progress update for an assigned task."""
    task = firebase_service.get_task(task_id)
    if not task:
        return jsonify({"error": "Task not found"}), 404

    user = g.current_user
    if task.get("assignedTo") != user.get("uid"):
        return jsonify({"error": "You can only update your own assigned tasks"}), 403

    body = request.get_json(silent=True)
    if not valid_fields(body):
        abort(400)

    explanation = (body.get("explanation") or "").strip()
    blockers = (body.get("blockers") or "").strip()

    try:
        progress = int(body.get("progress"))
    except (TypeError, ValueError):
        return jsonify({"error": "Progress must be an integer between 0 and 100"}), 400

    if not 0 <= progress <= 100:
        return jsonify({"error": "Progress must be between 0 and 100"}), 400
    if not explanation:
        return jsonify({"error": "Work explanation is required"}), 400

    if task.get("projectId") and bind_project({}, task):
        return {"error": "Project assignment changed"}, 403
    if type(body.get("progress")) is not int:
        return {"error": "Progress must be a whole number"}, 400
    status = status_for(progress)

    update_doc = firebase_service.add_task_update(
        task_id=task_id,
        member_uid=user["uid"],
        member_name=user.get("name", ""),
        status=status,
        progress=progress,
        explanation=explanation,
        blockers=blockers,
        batch=submission_batch(body, "update:" + task_id),
    )
    updated_task = firebase_service.get_task(task_id)
    if not updated_task or updated_task.get("assignedTo") != user["uid"]:
        abort(409)
    return jsonify({"update": update_doc, "task": updated_task}), 201


@tasks_bp.route("/<task_id>/updates", methods=["GET"])
@require_auth
def get_task_updates(task_id: str):
    """Get chronological progress updates for a task."""
    task = firebase_service.get_task(task_id)
    if not task:
        return jsonify({"error": "Task not found"}), 404
    if not _can_access_task(g.current_user, task):
        return jsonify({"error": "You do not have access to this task"}), 403

    updates = visible_history(firebase_service.list_task_updates(task_id))
    return jsonify({"updates": updates}), 200


@tasks_bp.route("/<task_id>/feedback", methods=["POST"])
@require_manager
def add_task_feedback(task_id: str):
    """Add manager feedback or remarks on a task."""
    task = firebase_service.get_task(task_id)
    if not task:
        return jsonify({"error": "Task not found"}), 404

    body = request.get_json(silent=True)
    if not valid_fields(body):
        abort(400)
    comment = (body.get("comment") or "").strip()
    if not comment:
        return jsonify({"error": "Feedback comment is required"}), 400

    fb = firebase_service.add_feedback(
        task_id=task_id,
        manager_uid=g.current_user["uid"],
        manager_name=g.current_user.get("name", "Manager"),
        member_id=task["assignedTo"],
        comment=comment,
    )
    return jsonify({"feedback": fb}), 201


@tasks_bp.route("/<task_id>/feedback", methods=["GET"])
@require_auth
def get_task_feedback(task_id: str):
    """Get manager feedback for a task."""
    task = firebase_service.get_task(task_id)
    if not task:
        return jsonify({"error": "Task not found"}), 404
    if not _can_access_task(g.current_user, task):
        return jsonify({"error": "You do not have access to this task"}), 403

    feedback = visible_history(firebase_service.list_task_feedback(task_id))
    return jsonify({"feedback": feedback}), 200

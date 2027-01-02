from firebase_admin.exceptions import FirebaseError
from flask import Blueprint, g, jsonify, request

from app.services.cache import members_cache
from app.services.directory import listed
from app.services.routing import MANAGER
from app.middleware.auth_middleware import require_admin, require_auth
from app.services.firebase_service import VALID_ROLES, firebase_service, is_admin_role

members_bp = Blueprint("members", __name__)


def build_member_stats(member: dict, tasks: list[dict]) -> dict:
    """Compute task counts, average progress, and last updated timestamp for a member."""
    total = len(tasks)
    pending = sum(1 for t in tasks if t.get("status") == "Pending")
    processing = sum(1 for t in tasks if t.get("status") == "Processing")
    completed = sum(1 for t in tasks if t.get("status") == "Completed")
    overdue = sum(1 for t in tasks if t.get("isOverdue"))
    overall_progress = (
        round(sum(int(t.get("progress", 0)) for t in tasks) / total) if total else 0
    )
    last_updated = max((t.get("updatedAt", "") for t in tasks), default=None)

    return {
        **member,
        "stats": {
            "assignedTasks": total,
            "pending": pending,
            "processing": processing,
            "completed": completed,
            "overdue": overdue,
            "overallProgress": overall_progress,
            "lastUpdated": last_updated,
        },
    }


@members_bp.route("", methods=["GET"])
@require_admin
def list_members():
    """Return team members (and optionally admins) with their task progress metrics.

    Supports ?summary=1 to return the lightweight roster without scanning all tasks.
    """
    include_admins = request.args.get("includeAdmins", "").lower() == "true"
    summary_only = request.args.get("summary", "").lower() in ("1", "true")
    cache_key = f"members:{id(firebase_service._db)}:{include_admins}:{summary_only}"
    generation = members_cache.generation
    cached = members_cache.get(cache_key)
    if cached is not None:
        return jsonify(cached), 200

    members = [m for m in firebase_service.list_members(include_admins=include_admins) if listed(m)]
    if summary_only:
        payload = {"members": members}
        members_cache.set(cache_key, payload, generation=generation)
        return jsonify(payload), 200

    all_tasks = firebase_service.list_tasks()

    tasks_by_member: dict[str, list[dict]] = {}
    for task in all_tasks:
        tasks_by_member.setdefault(task.get("assignedTo", ""), []).append(task)

    enriched = [
        build_member_stats(m, tasks_by_member.get(m["uid"], [])) for m in members
    ]
    payload = {"members": enriched}
    members_cache.set(cache_key, payload, generation=generation)
    return jsonify(payload), 200


@members_bp.route("", methods=["POST"])
@require_admin
def create_member():
    """Create a new member or admin user in Firebase Auth and Firestore."""
    body = request.get_json(silent=True) or {}
    if (not isinstance(body, dict) or type(body.get("isActive", True)) is not bool
            or any(not isinstance(body.get(k, ""), str) for k in ("name", "email", "password", "role"))):
        return {"error": "Invalid member fields"}, 400
    name = (body.get("name") or "").strip()
    email = (body.get("email") or "").strip().lower()
    password = body.get("password") or ""
    role = (body.get("role") or "member").strip().lower()
    is_active = bool(body.get("isActive", True))

    if not name:
        return jsonify({"error": "Name is required"}), 400
    if not email or "@" not in email:
        return jsonify({"error": "A valid email address is required"}), 400
    if email == MANAGER:
        return {"error": "Reserved manager address."}, 403
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters"}), 400
    if role not in VALID_ROLES:
        return jsonify({"error": "Role must be 'member' or 'admin'"}), 400

    try:
        user = firebase_service.create_user_by_admin(
            name=name,
            email=email,
            password=password,
            role=role,
            is_active=is_active,
        )
    except (ValueError, FirebaseError):
        return jsonify(error="Unable to create user"), 400

    return jsonify({"member": build_member_stats(user, [])}), 201


@members_bp.route("/<member_id>", methods=["PUT"])
@require_admin
def update_member(member_id: str):
    """Update an existing user's name, email, role, password, or active status."""
    body = request.get_json(silent=True) or {}
    if not isinstance(body, dict):
        return {"error": "Invalid member fields"}, 400
    if "isActive" in body and type(body["isActive"]) is not bool:
        return {"error":"Invalid active flag"},400
    existing = firebase_service.get_user(member_id) or {}
    if existing.get("removedAt"):
        return {"error":"Account archived"},409
    current_uid = g.current_user.get("uid")
    # Manager-only access (including UPI) depends on this address in both
    # Firebase and Firestore. Another admin must not be able to transfer it.
    existing_email = existing.get("email", "").lower()
    if existing_email == MANAGER and member_id != current_uid:
        return {"error": "Protected manager account."}, 403

    if "role" in body and body["role"] is not None:
        next_role = str(body["role"]).strip().lower()
        if next_role not in VALID_ROLES:
            return jsonify({"error": "Role must be 'member' or 'admin'"}), 400
        if member_id == current_uid and not is_admin_role(next_role):
            return jsonify({"error": "You cannot remove your own admin role"}), 400

    if "isActive" in body and body["isActive"] is False and member_id == current_uid:
        return jsonify({"error": "You cannot deactivate your own account"}), 400

    if "password" in body and body["password"]:
        if is_admin_role(existing.get("role")) or is_admin_role(str(body.get("role","")).strip()):
            return {"error":"Administrator passwords cannot be changed here."},403
        if len(str(body["password"])) < 6:
            return jsonify({"error": "Password must be at least 6 characters"}), 400

    if "email" in body and body["email"] is not None:
        email = str(body["email"]).strip().lower()
        if email != existing_email and MANAGER in (existing_email, email):
            return {"error": "Reserved manager address."}, 403
        if not email or "@" not in email:
            return jsonify({"error": "A valid email address is required"}), 400
        body["email"] = email

    try:
        updated = firebase_service.update_user_by_admin(member_id, body)
    except (ValueError, FirebaseError):
        return jsonify(error="Unable to update user"), 400

    if not updated:
        return jsonify({"error": "User not found"}), 404

    tasks = firebase_service.list_tasks(assigned_to=member_id)
    return jsonify({"member": build_member_stats(updated, tasks)}), 200


@members_bp.route("/<member_id>", methods=["GET"])
@require_auth
def get_member_detail(member_id: str):
    """Return a single user's profile, stats, and assigned tasks."""
    user = g.current_user
    if not is_admin_role(user.get("role")) and user.get("uid") != member_id:
        return jsonify({"error": "Access denied"}), 403

    member = firebase_service.get_user(member_id)
    if not member:
        return jsonify({"error": "User not found"}), 404

    tasks = firebase_service.list_tasks(assigned_to=member_id)
    return jsonify({"member": build_member_stats(member, tasks), "tasks": tasks}), 200

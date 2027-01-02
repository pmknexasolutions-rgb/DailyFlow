import calendar
from datetime import date, datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request

from app.services.cache import dashboard_cache
from app.services.directory import listed
from app.middleware.auth_middleware import require_admin, require_auth
from app.routes.members import build_member_stats
from app.services.firebase_service import firebase_service, is_admin_role, parse_date_prefix

dashboard_bp = Blueprint("dashboard", __name__)


def _compute_period_bounds(period: str, ref_date: date) -> tuple[date, date]:
    if period == "daily":
        return ref_date, ref_date
    if period == "weekly":
        return ref_date - timedelta(days=6), ref_date
    if period == "monthly":
        last_day = calendar.monthrange(ref_date.year, ref_date.month)[1]
        return date(ref_date.year, ref_date.month, 1), date(
            ref_date.year, ref_date.month, last_day
        )
    raise ValueError("Period must be daily, weekly, or monthly")


@dashboard_bp.route("/manager", methods=["GET"])
@dashboard_bp.route("/admin", methods=["GET"])
@require_admin
def manager_dashboard():
    """Aggregate KPIs, member progress, recent updates, and chart data for admins."""
    cache_key = f"mgr:{id(firebase_service._db)}"
    generation = dashboard_cache.generation
    cached = dashboard_cache.get(cache_key)
    if cached is not None:
        return jsonify(cached), 200

    all_users = [u for u in firebase_service.list_members(include_admins=True) if listed(u)]
    members = [u for u in all_users if not is_admin_role(u.get("role"))]
    tasks = firebase_service.list_tasks()
    recent_updates = firebase_service.list_recent_updates(limit=20)

    task_map = {t["taskId"]: t for t in tasks}
    tasks_by_user: dict[str, list[dict]] = {}
    for task in tasks:
        tasks_by_user.setdefault(task.get("assignedTo", ""), []).append(task)

    # Monitor all members plus any admin who has tasks assigned
    monitored_users = [
        u for u in all_users if (not is_admin_role(u.get("role"))) or tasks_by_user.get(u["uid"])
    ]
    member_progress = [
        build_member_stats(u, tasks_by_user.get(u["uid"], [])) for u in monitored_users
    ]

    pending_count = sum(1 for t in tasks if t.get("status") == "Pending")
    processing_count = sum(1 for t in tasks if t.get("status") == "Processing")
    completed_count = sum(1 for t in tasks if t.get("status") == "Completed")
    overdue_tasks = [t for t in tasks if t.get("isOverdue")]

    enriched_updates = []
    for upd in recent_updates:
        parent_task = task_map.get(upd.get("taskId"), {})
        enriched_updates.append(
            {
                **upd,
                "taskTitle": parent_task.get("title", "Deleted or Unknown Task"),
            }
        )

    status_distribution = [
        {"name": "Pending", "value": pending_count, "color": "#F59E0B"},
        {"name": "Processing", "value": processing_count, "color": "#3B82F6"},
        {"name": "Completed", "value": completed_count, "color": "#10B981"},
    ]

    member_workload = [
        {
            "name": m["name"].split(" ")[0],
            "fullName": m["name"],
            "pending": m["stats"]["pending"],
            "processing": m["stats"]["processing"],
            "completed": m["stats"]["completed"],
            "overallProgress": m["stats"]["overallProgress"],
        }
        for m in member_progress
    ]

    payload = {
        "summary": {
            "totalMembers": len(members),
            "totalUsers": len(all_users),
            "totalTasks": len(tasks),
            "pendingTasks": pending_count,
            "processingTasks": processing_count,
            "completedTasks": completed_count,
            "overdueTasks": len(overdue_tasks),
        },
        "memberProgress": member_progress,
        "allUsers": all_users,
        "recentUpdates": enriched_updates,
        "overdueTasks": overdue_tasks,
        "charts": {
            "statusDistribution": status_distribution,
            "memberWorkload": member_workload,
        },
    }
    dashboard_cache.set(cache_key, payload, generation=generation)
    return jsonify(payload), 200


@dashboard_bp.route("/reports", methods=["GET"])
@require_admin
def admin_reports():
    """Generate daily, weekly, or monthly activity and task completion reports."""
    period = (request.args.get("period") or "daily").strip().lower()
    date_param = (request.args.get("date") or "").strip()

    try:
        ref_date = (
            datetime.strptime(date_param, "%Y-%m-%d").date()
            if date_param
            else datetime.now(timezone.utc).date()
        )
        start_date, end_date = _compute_period_bounds(period, ref_date)
    except (ValueError, OverflowError):
        return jsonify(error="Invalid report date or period"), 400

    start_str = start_date.isoformat()
    end_str = end_date.isoformat()

    cache_key = f"rpt:{id(firebase_service._db)}:{period}:{start_str}:{end_str}"
    generation = dashboard_cache.generation
    cached = dashboard_cache.get(cache_key)
    if cached is not None:
        return jsonify(cached), 200

    all_users = firebase_service.list_members(include_admins=True)
    tasks = firebase_service.list_tasks()
    all_updates = firebase_service.list_all_updates(start_iso=start_str, end_iso=end_str)
    task_map = {t["taskId"]: t for t in tasks}

    def in_range(date_prefix: str | None) -> bool:
        return bool(date_prefix and start_str <= date_prefix <= end_str)

    period_updates = [
        {
            **upd,
            "taskTitle": task_map.get(upd.get("taskId"), {}).get("title", "Unknown Task"),
        }
        for upd in all_updates
        if in_range(parse_date_prefix(upd.get("submittedAt")))
    ]

    assigned_in_period = [
        t
        for t in tasks
        if in_range(parse_date_prefix(t.get("assignedDate")) or parse_date_prefix(t.get("createdAt")))
    ]
    due_in_period = [t for t in tasks if in_range(parse_date_prefix(t.get("dueDate")))]
    completed_in_period = [
        t
        for t in tasks
        if t.get("status") == "Completed" and in_range(parse_date_prefix(t.get("updatedAt")))
    ]

    # Daily trend across the selected window
    day_buckets: dict[str, dict[str, int]] = {}
    cursor = start_date
    while cursor <= end_date:
        key = cursor.isoformat()
        day_buckets[key] = {
            "date": key,
            "label": cursor.strftime("%b %d"),
            "updates": 0,
            "assigned": 0,
            "completed": 0,
        }
        if cursor == end_date:
            break
        cursor += timedelta(days=1)

    for upd in period_updates:
        day_key = parse_date_prefix(upd.get("submittedAt"))
        if day_key in day_buckets:
            day_buckets[day_key]["updates"] += 1

    for t in assigned_in_period:
        day_key = parse_date_prefix(t.get("assignedDate")) or parse_date_prefix(t.get("createdAt"))
        if day_key in day_buckets:
            day_buckets[day_key]["assigned"] += 1

    for t in completed_in_period:
        day_key = parse_date_prefix(t.get("updatedAt"))
        if day_key in day_buckets:
            day_buckets[day_key]["completed"] += 1

    # Per-member activity breakdown
    updates_by_user: dict[str, list[dict]] = {}
    for upd in period_updates:
        updates_by_user.setdefault(upd.get("memberId", ""), []).append(upd)

    tasks_by_user: dict[str, list[dict]] = {}
    for t in tasks:
        tasks_by_user.setdefault(t.get("assignedTo", ""), []).append(t)

    member_activity = []
    for user in all_users:
        uid = user["uid"]
        user_tasks = tasks_by_user.get(uid, [])
        if is_admin_role(user.get("role")) and not user_tasks and not updates_by_user.get(uid):
            continue
        user_updates = updates_by_user.get(uid, [])
        total = len(user_tasks)
        pending = sum(1 for t in user_tasks if t.get("status") == "Pending")
        processing = sum(1 for t in user_tasks if t.get("status") == "Processing")
        completed = sum(1 for t in user_tasks if t.get("status") == "Completed")
        overdue = sum(1 for t in user_tasks if t.get("isOverdue"))
        avg_progress = (
            round(sum(int(t.get("progress", 0)) for t in user_tasks) / total) if total else 0
        )
        latest_upd = user_updates[0] if user_updates else None

        member_activity.append(
            {
                "uid": uid,
                "name": user.get("name", ""),
                "email": user.get("email", ""),
                "role": user.get("role", "member"),
                "tasksAssigned": total,
                "pending": pending,
                "processing": processing,
                "completed": completed,
                "overdue": overdue,
                "updatesCount": len(user_updates),
                "avgProgress": avg_progress,
                "lastActivityAt": latest_upd.get("submittedAt") if latest_upd else None,
                "latestExplanation": latest_upd.get("explanation") if latest_upd else "",
            }
        )

    total_tasks = len(tasks)
    completed_total = sum(1 for t in tasks if t.get("status") == "Completed")
    completion_rate = round((completed_total / total_tasks) * 100) if total_tasks else 0

    report_payload = {
        "period": period,
        "startDate": start_str,
        "endDate": end_str,
        "summary": {
            "tasksAssigned": len(assigned_in_period),
            "tasksDue": len(due_in_period),
            "tasksCompleted": len(completed_in_period),
            "updatesSubmitted": len(period_updates),
            "activeMembersCount": sum(1 for m in member_activity if m["updatesCount"] > 0),
            "overdueTasks": sum(1 for t in tasks if t.get("isOverdue")),
            "completionRate": completion_rate,
        },
        "dailyTrend": list(day_buckets.values()),
        "memberActivity": member_activity,
        "activityFeed": period_updates,
    }
    dashboard_cache.set(cache_key, report_payload, generation=generation, ttl=30.0)
    return jsonify(report_payload), 200


@dashboard_bp.route("/member", methods=["GET"])
@require_auth
def member_dashboard():
    """Return personalized dashboard metrics, tasks, updates, and feedback for a member."""
    uid = g.current_user["uid"]
    cache_key = f"mem:{id(firebase_service._db)}:{uid}"
    generation = dashboard_cache.generation
    cached = dashboard_cache.get(cache_key)
    if cached is not None:
        return jsonify(cached), 200

    tasks = firebase_service.list_tasks(assigned_to=uid)
    recent_updates = firebase_service.list_recent_updates(limit=10, member_id=uid)
    recent_feedback = firebase_service.list_member_feedback(member_id=uid, limit=10)

    task_map = {t["taskId"]: t for t in tasks}

    total = len(tasks)
    pending_count = sum(1 for t in tasks if t.get("status") == "Pending")
    processing_count = sum(1 for t in tasks if t.get("status") == "Processing")
    completed_count = sum(1 for t in tasks if t.get("status") == "Completed")
    overdue_count = sum(1 for t in tasks if t.get("isOverdue"))
    avg_progress = (
        round(sum(int(t.get("progress", 0)) for t in tasks) / total) if total else 0
    )

    enriched_updates = [
        {
            **upd,
            "taskTitle": task_map.get(upd.get("taskId"), {}).get("title", "Task"),
        }
        for upd in recent_updates
    ]
    enriched_feedback = [
        {
            **fb,
            "taskTitle": task_map.get(fb.get("taskId"), {}).get("title", "Task"),
        }
        for fb in recent_feedback
    ]

    member_payload = {
        "summary": {
            "totalTasks": total,
            "pendingTasks": pending_count,
            "processingTasks": processing_count,
            "completedTasks": completed_count,
            "overdueTasks": overdue_count,
            "averageProgress": avg_progress,
        },
        "tasks": tasks,
        "recentUpdates": enriched_updates,
        "recentFeedback": enriched_feedback,
    }
    dashboard_cache.set(cache_key, member_payload, generation=generation)
    return jsonify(member_payload), 200

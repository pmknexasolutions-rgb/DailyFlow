from calendar import monthrange
from app.routes.teams import led_team
from datetime import date, datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request
from google.api_core.exceptions import AlreadyExists

from app.services.directory import listed
from app.middleware.auth_middleware import require_auth
from app.services.firebase_service import firebase_service as service

attendance = Blueprint("attendance", __name__)
IST = timezone(timedelta(hours=5, minutes=30))
STATUSES = ("Present", "Absent", "Half day", "On leave", "Unmarked")


def roster():
    return [p for p in service.list_members(include_admins=True)
            if listed(p) and p.get("isActive", True) and not p.get("removedAt")]


@attendance.after_request
def private(response):
    response.headers["Cache-Control"] = "private, no-store"
    return response


@attendance.get("")
@require_auth
def read_month():
    month = request.args.get("month", "")
    try:
        if date.fromisoformat(month + "-01").isoformat()[:7] != month:
            raise ValueError
    except ValueError:
        return jsonify(error="Choose a valid month."), 400

    admin = g.current_user.get("role") == "admin"
    team = None if admin else led_team()
    uid = g.current_user["uid"]
    users = roster() if admin or team else [g.current_user]
    people = [dict(uid=p["uid"], name=p.get("name"), email=p.get("email"),
                   editable=admin or bool(team and p["uid"] != uid))
              for p in users if not team or p["uid"] in team["memberIds"]]
    visible = {p["uid"] for p in people}
    days = {}
    for doc in service.db.collection("attendance").where("month", "==", month).stream():
        record = doc.to_dict()
        marks = {k:v for k,v in record["marks"].items() if k in visible}
        if admin or team:
            days[doc.id] = dict(marks=marks, version=record["version"])
        elif marks:
            days[doc.id] = dict(marks=marks)
    first = date.fromisoformat(month + "-01")
    last = first.replace(day=monthrange(first.year, first.month)[1])
    for day, ids in leave_days(first, last, visible).items():
        entry = days.setdefault(day, {"marks":{}})
        entry["marks"].update(dict.fromkeys(ids, "On leave"))
        entry["approved"] = sorted(ids)
        if admin or team:
            entry.setdefault("version", 0)
    return jsonify(people=people, days=days, teamName=team["name"] if team else None)


def leave_days(first, last, visible):
    # Read live decisions first. Archiving atomically replaces them with
    # attendance-only intervals, so an approval never depends on mail delivery.
    days = {}
    for source in ("leave_requests", "attendance_leave"):
        for snap in service.db.collection(source).where("end", ">=", first.isoformat()).stream():
            r = snap.to_dict()
            if r.get("uid") not in visible or not r.get("end") or not r.get("start"):
                continue
            if source == "leave_requests" and (r.get("kind") != "Leave" or r.get("status") != "Approved"):
                continue
            start = max(first, date.fromisoformat(r["start"]))
            end = min(last, date.fromisoformat(r["end"]))
            for offset in range((end-start).days+1):
                day = (start + timedelta(days=offset)).isoformat()
                days.setdefault(day,set()).add(r["uid"])
    return days


@attendance.put("/<day>")
@require_auth
def update_day(day):
    admin = g.current_user.get("role") == "admin"
    team = None if admin else led_team()
    if not admin and not team:
        return jsonify(error="Only admins and team leads can change attendance."), 403
    now = datetime.now(IST)
    try:
        selected = date.fromisoformat(day)
        if selected.isoformat() != day or selected > now.date():
            raise ValueError
    except ValueError:
        return jsonify(error="Choose today or an earlier date."), 400
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or type(data.get("version")) is not int:
        return jsonify(error="Missing register version."), 400
    changes = data.get("changes")
    if not isinstance(changes, dict) or not changes:
        return jsonify(error="Select attendance first."), 400
    active = {p["uid"] for p in roster()}
    if team:
        active.intersection_update(team["memberIds"])
        if any(uid not in active or uid == g.current_user["uid"] for uid in changes):
            return jsonify(error="You can mark attendance only for your teammates."), 403
    if any(uid not in active or status not in STATUSES for uid, status in changes.items()):
        return jsonify(error="Invalid person or status. Refresh the roster."), 400

    approved = leave_days(selected, selected, active).get(day, set())
    if approved.intersection(changes):
        return jsonify(error="Approved leave is marked automatically. Refresh attendance."), 409
    ref = service.db.collection("attendance").document(day)
    snap = ref.get()
    current = snap.to_dict() or {}
    if current.get("version", 0) != data["version"]:
        return jsonify(error="Attendance changed. Reload before editing."), 409
    marks = current.get("marks", {})
    for uid, status in changes.items():
        if status == "Unmarked":
            marks.pop(uid, None)
        else:
            marks[uid] = status
    record = dict(month=day[:7], marks=marks, version=data["version"] + 1,
                  updatedBy=g.current_user["uid"], updatedAt=now.isoformat())
    if snap.exists:
        ref.update(record, option=service.db.write_option(last_update_time=snap.update_time))
    else:
        try:
            ref.create(record)
        except AlreadyExists:
            return jsonify(error="Attendance changed. Reload before editing."), 409
    result = {k:v for k,v in marks.items() if k in active}
    result.update(dict.fromkeys(approved, "On leave"))
    return jsonify(marks=result, version=record["version"], approved=sorted(approved))

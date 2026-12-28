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
    users = roster() if admin else [g.current_user]
    people = [dict(uid=p["uid"], name=p.get("name"), email=p.get("email"))
              for p in users]
    visible = {p["uid"] for p in users}
    days = {}
    for doc in service.db.collection("attendance").where("month", "==", month).stream():
        record = doc.to_dict()
        marks = record["marks"]
        if admin:
            days[doc.id] = dict(marks={k: v for k, v in marks.items() if k in visible}, version=record["version"])
        elif g.current_user["uid"] in marks:
            uid = g.current_user["uid"]
            days[doc.id] = dict(marks={uid: marks[uid]})
    return jsonify(people=people, days=days)


@attendance.put("/<day>")
@require_auth
def update_day(day):
    if g.current_user.get("role") != "admin":
        return jsonify(error="Only admins can change attendance."), 403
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
    if any(uid not in active or status not in STATUSES for uid, status in changes.items()):
        return jsonify(error="Invalid person or status. Refresh the roster."), 400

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
    return jsonify(marks={k: v for k, v in marks.items() if k in active}, version=record["version"])

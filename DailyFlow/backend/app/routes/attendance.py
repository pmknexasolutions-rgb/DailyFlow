from calendar import monthrange
from app.routes.teams import led_team
from datetime import date, datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request
from google.api_core.exceptions import AlreadyExists

from app.services.cache import roster_cache
from app.services.directory import listed
from app.middleware.auth_middleware import require_auth
from app.services.firebase_service import firebase_service as service

attendance = Blueprint("attendance", __name__)
IST = timezone(timedelta(hours=5, minutes=30))
STATUSES = ("Present", "Absent", "Half day", "On leave", "Unmarked")


def roster(team=None, *, use_cache=False):
    cache_key = None
    if use_cache:
        cache_key = (
            f"att_team:{id(service._db)}:{team['id']}:{tuple(team['memberIds'])!r}"
            if team
            else f"att_roster:{id(service._db)}"
        )
        generation = roster_cache.generation
        cached = roster_cache.get(cache_key)
        if cached is not None:
            return cached
    users = (service.get_users_batch(team["memberIds"], use_cache=use_cache).values()
             if team else service.list_members(include_admins=True))
    people = [p for p in users
              if listed(p) and p.get("isActive", True) is True and not p.get("removedAt")]
    if cache_key is not None:
        roster_cache.set(cache_key, people, ttl=30.0, generation=generation)
    return people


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
    users = roster(team, use_cache=True) if admin or team else [g.current_user]
    people = [dict(uid=p["uid"], name=p.get("name"), email=p.get("email"),
                   editable=admin or bool(team))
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
        collection = service.db.collection(source)
        query = (collection.where("uid", "==", next(iter(visible))) if len(visible) == 1
                 else collection.where("end", ">=", first.isoformat()))
        for snap in query.stream():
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
    targets = list(changes.keys())
    if team and not set(team["memberIds"]).issuperset(targets):
        return jsonify(error="You can mark attendance only for your own team."), 403
    fresh_users = service.get_users_batch(targets, use_cache=False)
    fresh_active = {
        p["uid"]
        for p in fresh_users.values()
        if listed(p) and p.get("isActive", True) is True and not p.get("removedAt")
    }
    if any(uid not in fresh_active or status not in STATUSES for uid, status in changes.items()):
        return jsonify(error="Invalid person or status. Refresh the roster."), 400
    active = {p["uid"] for p in roster(team, use_cache=True)}
    if team:
        active.intersection_update(team["memberIds"])
    active.update(fresh_active)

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

"""Company portfolio, private directory and leave requests."""
import os
import re
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlsplit
from uuid import uuid4

import requests
from flask import Blueprint, abort, g, request
from werkzeug.exceptions import BadRequest

from app.middleware.auth_middleware import require_auth
from app.services.firebase_service import firebase_service as fs, utc_now_iso

company = Blueprint("company", __name__)
MANAGER = "pmknexasolutions@gmail.com"
APP = "https://dailyflow-nine-kappa.vercel.app"
IST = timezone(timedelta(hours=5, minutes=30))
CATEGORIES = ("Interns", "Employees", "Clients", "Vendors")


def manager():
    return (g.current_user.get("role") in ("admin", "manager")
            and g.current_user.get("email", "").lower() == MANAGER
            and g.decoded_token.get("email", "").lower() == MANAGER)


@company.after_request
def private(response):
    response.headers["Cache-Control"] = "private, no-store"
    return response


@company.errorhandler(BadRequest)
def invalid(error):
    return {"error": error.description}, 400


def field(key, limit, required=True):
    body = request.get_json(silent=True)
    val = body.get(key, "") if isinstance(body, dict) else None
    if (not isinstance(val, str) or len(val) > limit or "\x00" in val
            or (required and not val.strip())):
        abort(400, description=f"Check {key} (maximum {limit} characters).")
    return val.strip()


def collection(name):
    return fs.db.collection(name)


def rows(query):
    items = [dict(doc.to_dict(), id=doc.id) for doc in query.stream()]
    return sorted(items, key=lambda x: x["createdAt"], reverse=True)


def store(name, key, record):
    ref = collection(name).document(key or uuid4().hex)
    if key:
        if not ref.get().exists:
            abort(404)
        ref.update(record)
    else:
        ref.create(dict(record, createdAt=utc_now_iso(), createdBy=g.current_user["uid"]))
    return {"id": ref.id}, 200 if key else 201


@company.route("/showcase", methods=["GET", "POST"])
@company.put("/showcase/<key>")
@require_auth
def showcase(key=None):
    if request.method == "GET":
        items = rows(collection("company_projects"))
        for item in items:
            item.pop("readme", None)
        return {"items": items, "manager": manager()}
    if not manager():
        return {"error": "Manager access required."}, 403
    url = field("url", 2048)
    try:
        link = urlsplit(url)
        if (link.scheme != "https" or not link.hostname or link.username is not None
                or any(c.isspace() or c == chr(92) for c in url)):
            raise ValueError
        _ = link.port
    except ValueError:
        abort(400, description="Enter a valid HTTPS deployment link.")
    return store("company_projects", key, dict(
        title=field("title", 110), url=url, objective=field("objective", 1200),
        technologies=field("technologies", 350), readme=field("readme", 100000, False)))


@company.get("/showcase/<key>")
@require_auth
def readme(key):
    snap = collection("company_projects").document(key).get()
    if not snap.exists:
        abort(404)
    return dict(snap.to_dict(), id=key)


@company.route("/directory", methods=["GET", "POST"])
@company.put("/directory/<key>")
@require_auth
def directory(key=None):
    if g.current_user.get("role") != "admin":
        return {"error": "Admin access required."}, 403
    if request.method == "GET":
        return {"items": rows(collection("company_contacts"))}
    category = field("category", 20)
    email = field("email", 254, False)
    phone = field("phone", 30, False)
    if category not in CATEGORIES:
        abort(400, description="Choose a directory list.")
    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        abort(400, description="Check the email address.")
    if phone and not re.fullmatch(r"[+()0-9 .-]{5,30}", phone):
        abort(400, description="Check the phone number.")
    return store("company_contacts", key, dict(
        category=category, name=field("name", 120), email=email, phone=phone,
        detail=field("detail", 160, False)))


def configured():
    return bool(os.getenv("RESEND_API_KEY") and os.getenv("RESEND_FROM"))


def notify(ref, record):
    """Only email the configured manager or the original requester's saved address."""
    if not configured():
        return "Not configured"
    pending = record["status"] == "Pending"
    kind = record["kind"]
    when = record["start"] + " to " + record["end"]
    if record["out"]:
        when += f" ({record['out']} to {record['back']} IST)"
    recipient = MANAGER if pending else record["email"]
    link = f"{APP}/requests?request={ref.id}"
    if pending:
        subject = f"DailyFlow · New {kind.lower()} request"
        text = (f"{record['name']} ({record['email']}) requested {kind.lower()}.\n"
                f"When: {when}\nReason: {record['reason']}\n\n"
                f"Sign in as manager to approve or decline:\n{link}")
    else:
        status = record["status"].lower()
        subject = f"DailyFlow · {kind} request {status}"
        text = (f"Hello {record['name']},\n\nYour manager has {status} your "
                f"{kind.lower()} request.\nWhen: {when}\n\nView request:\n{link}")
    try:
        response = requests.post("https://api.resend.com/emails", timeout=(3, 7),
            headers={"Authorization": "Bearer " + os.environ["RESEND_API_KEY"],
                     "Idempotency-Key": f"dailyflow/{ref.id}/{record['status']}"},
            json={"from": os.environ["RESEND_FROM"], "to": [recipient],
                  "subject": subject, "text": text})
        if response.ok and response.json().get("id"):
            return "Accepted by Resend"
    except (requests.RequestException, ValueError):
        pass
    return "Unconfirmed"


def deliver(ref, record):
    field_name = "requestMail" if record["status"] == "Pending" else "decisionMail"
    result = notify(ref, record)
    ref.update({field_name: result})
    return {"id": ref.id, "mail": result}


@company.route("/requests", methods=["GET", "POST"])
@require_auth
def leave():
    user = g.current_user
    requests_db = collection("leave_requests")
    mine = requests_db.where("uid", "==", user["uid"])
    if request.method == "GET":
        return {"items": rows(requests_db if manager() else mine),
                "manager": manager(), "mailReady": configured()}
    if manager():
        return {"error": "The manager cannot approve their own requests."}, 403
    kind = field("kind", 24)
    if kind not in ("Leave", "Outside permission"):
        abort(400, description="Choose leave or outside permission.")
    start = field("start", 10)
    end = field("end", 10) if kind == "Leave" else start
    try:
        if not datetime.now(IST).date() <= date.fromisoformat(start) <= date.fromisoformat(end):
            raise ValueError
    except ValueError:
        abort(400, description="Choose today or a future date and check the end date.")
    out = back = ""
    if kind == "Outside permission":
        out, back = field("out", 5), field("back", 5)
        if not all(re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", t) for t in (out, back)) or back <= out:
            abort(400, description="Choose a return time after departure.")
    reason = field("reason", 1200)
    previous = [r for r in rows(mine) if r["status"] == "Pending"]
    if len(previous) >= 5 or any((r["kind"], r["start"], r["end"], r["out"], r["back"])
                                   == (kind, start, end, out, back) for r in previous):
        return {"error": "Check your pending requests for duplicates or the five-request limit."}, 409
    record = dict(uid=user["uid"], name=user["name"], email=user["email"],
                  start=start, end=end, kind=kind, out=out, back=back, reason=reason,
                  status="Pending", createdAt=utc_now_iso(), requestMail="Queued")
    ref = requests_db.document(uuid4().hex)
    ref.create(record)
    return deliver(ref, record), 201


@company.post("/requests/<key>/decision")
@require_auth
def decide(key):
    if not manager():
        return {"error": "Manager access required."}, 403
    ref = collection("leave_requests").document(key)
    snap = ref.get()
    if not snap.exists:
        abort(404)
    record = snap.to_dict()
    if record["status"] != "Pending" or record["uid"] == g.current_user["uid"]:
        return {"error": "This request cannot be decided. Reload the list."}, 409
    status = field("status", 12)
    if status not in ("Approved", "Declined"):
        abort(400, description="Choose approve or decline.")
    patch = dict(status=status, decidedAt=utc_now_iso(), decidedBy=g.current_user["uid"],
                 decisionMail="Queued")
    ref.update(patch, option=fs.db.write_option(last_update_time=snap.update_time))
    return deliver(ref, {**record, **patch})


@company.post("/requests/<key>/retry")
@require_auth
def retry(key):
    if not manager():
        return {"error": "Manager access required."}, 403
    ref = collection("leave_requests").document(key)
    record = ref.get().to_dict()
    if not record:
        abort(404)
    state = record.get("requestMail" if record["status"] == "Pending" else "decisionMail")
    if state == "Accepted by Resend":
        return {"error": "Email already accepted."}, 409
    return deliver(ref, record)

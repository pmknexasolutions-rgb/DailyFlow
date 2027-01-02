"""Company portfolio, private directory and leave requests."""
import re
from hashlib import sha256
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlsplit
from uuid import uuid4

from app.services.mail import authorize_worker, private_script, configured, send_notification, connect, setup_script
from flask import Blueprint, abort, g, request
from werkzeug.exceptions import BadRequest

from app.middleware.auth_middleware import require_auth
from app.services.firebase_service import firebase_service as fs, utc_now_iso

from app.services.routing import MANAGER, route, team_lead, ticket

company = Blueprint("company", __name__)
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
        snap = ref.get()
        if not snap.exists:
            abort(404)
        ref.update(record, option=fs.db.write_option(last_update_time=snap.update_time))
    else:
        ref.create(dict(record, createdAt=utc_now_iso(), createdBy=g.current_user["uid"]))
    return {"id": ref.id}, 200 if key else 201


@company.route("/showcase", methods=["GET", "POST"])
@company.put("/showcase/<key>")
@require_auth
def showcase(key=None):
    if request.method in ("GET", "HEAD"):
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
    if request.method in ("GET", "HEAD"):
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


def email_fields(record, key):
    """Use the server-selected approver or the saved applicant address."""
    pending = record["status"] == "Pending"
    kind = record["kind"]
    when = record["start"] + " to " + record["end"]
    if record["out"]:
        when += f" ({record['out']} to {record['back']} IST)"
    recipient = record.get("approverEmail", MANAGER) if pending else record["email"]
    link = f"{APP}/requests?request={key}"
    if pending:
        subject = f"DailyFlow · New {kind.lower()} request"
        instructions = "Open PMK DailyFlow in the Gmail side panel to approve or reject."
        if record.get("leadUid"):
            instructions = "Sign in to DailyFlow with your team lead account to decide this request."
            if record.get("replyEnabled"):
                subject = f"DailyFlow - New {kind.lower()} request [DF-{key}-{ticket(record,key)}]"
                instructions = ("Reply with just APPROVE or REJECT on the first line within 14 days. "
                                "Keep the subject unchanged. Do not forward this email. "
                                "Replies are checked every five minutes. You can also use DailyFlow.")
        text = (f"{instructions}\n\n{record['name']} ({record['email']}) requested {kind.lower()}.\n"
                f"When: {when}\nReason: {record['reason']}\n\nReview in DailyFlow:\n{link}")
    else:
        status = record["status"].lower()
        subject = f"DailyFlow · {kind} request {status}"
        text = (f"Hello {record['name']},\n\nDailyFlow has recorded your "
                f"{kind.lower()} request as {status}.\nWhen: {when}\n\nView request:\n{link}")
    return recipient, subject, text


def mail_job(record, key):
    suffix = ("-" + record["noticeId"]) if record["status"] == "Pending" and (
        record.get("leadUid") or record.get("resent")) else ""
    return key + "-" + record["status"] + suffix


def deliver(ref, record):
    field_name = "requestMail" if record["status"] == "Pending" else "decisionMail"
    result = send_notification(*email_fields(record, ref.id), mail_job(record, ref.id))
    snap = ref.get()
    if snap.exists and mail_job(snap.to_dict(),ref.id) == mail_job(record,ref.id):
        ref.update({field_name: result, "awaitingMail": result == "Queued"},
                   option=fs.db.write_option(last_update_time=snap.update_time))
    return {"id": ref.id, "mail": result}


@company.route("/requests", methods=["GET", "POST"])
@require_auth
def leave():
    user = g.current_user
    requests_db = collection("leave_requests")
    mine = requests_db.where("uid", "==", user["uid"])
    if request.method in ("GET", "HEAD"):
        from app.routes.workspace import settings
        from app.routes.teams import led_team
        items = rows(requests_db if manager() else mine)
        team = None if manager() else led_team()
        if team and user.get("email","").lower() != MANAGER:
            for item in rows(requests_db.where("status","==","Pending")):
                if item["uid"] != user["uid"] and item["uid"] in team["memberIds"]:
                    items.append(dict(item, review=True))
            items.sort(key=lambda r:r["createdAt"],reverse=True)
        for item in items:
            item["sentToLead"] = bool(item.get("leadUid"))
            for hidden in ("approverEmail","noticeId","leadUid","routedAt","replyEnabled"):
                item.pop(hidden,None)
        return {"storageReady": bool(settings().get("url")), "items": items,
                "manager": manager(), "mailReady": configured()}
    if manager():
        return {"error": "The manager cannot approve their own requests."}, 403
    kind = field("kind", 24)
    if kind not in ("Leave", "Outside permission"):
        abort(400, description="Choose leave or outside permission.")
    start = field("start", 10)
    end = field("end", 10) if kind == "Leave" else start
    try:
        start, end = date.fromisoformat(start).isoformat(), date.fromisoformat(end).isoformat()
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
    # Serialize the pending-count and duplicate checks across workers.
    guard = collection("leave_versions").document(user["uid"])
    version = guard.get()
    previous = [r for r in rows(mine) if r["status"] == "Pending"]
    if len(previous) >= 5 or any((r["kind"], r["start"], r["end"], r["out"], r["back"])
                                   == (kind, start, end, out, back) for r in previous):
        return {"error": "Check your pending requests for duplicates or the five-request limit."}, 409
    record = dict(uid=user["uid"], name=user["name"], email=user["email"],
                  start=start, end=end, kind=kind, out=out, back=back, reason=reason,
                  status="Pending", createdAt=utc_now_iso(), requestMail="Queued")
    record.update(route(user["uid"]))
    key = uuid4().hex
    if "requestId" in request.json:
        request_id = field("requestId", 64)
        key = sha256(f"{user['uid']}:{request_id}".encode()).hexdigest()[:32]
    ref = requests_db.document(key)
    batch = fs.db.batch()
    batch.create(ref, record)
    if version.exists:
        batch.update(guard, {"last": key}, option=fs.db.write_option(last_update_time=version.update_time))
    else:
        batch.create(guard, {"last": key})
    batch.commit()
    return deliver(ref, record), 201


@company.post("/requests/<key>/decision")
@require_auth
def decide(key):
    return decide_as(key, g.current_user["uid"], require_lead=not manager())


def decide_as(key, uid, require_lead=False, reply=None):
    ref = collection("leave_requests").document(key)
    snap = ref.get()
    if not snap.exists:
        if reply:
            return {"ignored": True}
        abort(404)
    record = snap.to_dict()
    if require_lead:
        lead = team_lead(record["uid"])
        if not lead or lead["uid"] != uid:
            return {"error":"Only the current approver can decide this request."},403
    if reply:
        from app.services.routing import valid_reply
        if not valid_reply(record,key,reply["sender"],reply["proof"]):
            return {"ignored": True}
        uid = record["leadUid"]
    if record["status"] != "Pending" or record["uid"] == uid:
        return {"error": "This request cannot be decided. Reload the list."}, 409
    status = reply["status"] if reply else field("status", 12)
    if status not in ("Approved", "Declined"):
        abort(400, description="Choose approve or decline.")
    patch = dict(status=status, decidedAt=utc_now_iso(), decidedBy=uid,
                 decisionMail="Queued", awaitingMail=False, decisionSource="reply" if reply else "app")
    ref.update(patch, option=fs.db.write_option(last_update_time=snap.update_time))
    return deliver(ref, {**record, **patch})


@company.post("/requests/<key>/retry")
@require_auth
def retry(key):
    if not manager():
        return {"error": "Manager access required."}, 403
    ref = collection("leave_requests").document(key)
    snap = ref.get()
    record = snap.to_dict()
    if not record:
        abort(404)
    state = record.get("requestMail" if record["status"] == "Pending" else "decisionMail")
    if record["status"] == "Pending" and (state != "Submitted" or (request.get_json(silent=True) or {}).get("resend") is True):
        patch = dict(route(record["uid"]),requestMail="Queued",awaitingMail=False,resent=True)
        ref.update(patch,option=fs.db.write_option(last_update_time=snap.update_time))
        return deliver(ref,{**record,**patch})
    if state == "Submitted":
        return {"error": "Email already accepted."}, 409
    return deliver(ref, record)


@company.post("/mail/setup")
@require_auth
def mail_setup():
    if not manager():
        abort(403)
    script = private_script() if (request.get_json(silent=True) or {}).get("private") else setup_script()
    if not script:
        return {"error": "Mail setup is unavailable. Check server configuration."}, 503
    return {"script": script}


@company.post("/mail/connect")
@require_auth
def mail_connect():
    if not manager():
        abort(403)
    try:
        ok = connect(field("url", 512))
    except ConnectionError as exc:
        return {"error": str(exc)}, 400
    if not ok:
        return {"error": "Google did not confirm the signed request. Use the private Gmail setup."}, 400
    return {"connected": True}


@company.post("/mail/worker")
def mail_worker():
    action = field("action", 12)
    if not authorize_worker(request.headers.get("Authorization", ""), action):
        abort(403)
    if action == "install":
        return {"connected": True}
    from app.services import claims
    records = collection("leave_requests")
    if action == "poll":
        jobs = []
        for doc in records.where("awaitingMail", "==", True).stream():
            record = doc.to_dict()
            if record["status"] == "Pending" and record.get("leadUid"):
                lead = team_lead(record["uid"])
                if not lead or lead["uid"] != record["leadUid"] or lead["email"].lower() != record["approverEmail"]:
                    patch = dict(route(record["uid"]),resent=True)
                    records.document(doc.id).update(patch,option=fs.db.write_option(last_update_time=doc.update_time))
                    record.update(patch)
            to, subject, text = email_fields(record, doc.id)
            if not re.fullmatch(r"[^\s@,;<>]+@[^\s@,;<>]+", to):
                continue
            jobs.append(dict(id=mail_job(record,doc.id), to=to, subject=subject, text=text))
            if len(jobs) == 10:
                break
        jobs.extend(claims.queued(10-len(jobs)))
        return {"jobs": jobs}
    if action not in ("sent", "failed"):
        abort(400)
    job = field("id", 90)
    if re.fullmatch("claim-[a-f0-9]{32}",job):
        return claims.acknowledge(job,action)
    key = job.partition("-")[0]
    if not re.fullmatch("[a-f0-9]{32}", key):
        abort(400)
    ref = records.document(key)
    snap = ref.get()
    record = snap.to_dict() or {}
    if record.get("awaitingMail") and mail_job(record,key) == job:
        name = "requestMail" if record["status"] == "Pending" else "decisionMail"
        ref.update({name: "Submitted" if action == "sent" else "Failed", "awaitingMail": False},
                   option=fs.db.write_option(last_update_time=snap.update_time))
    return {"ok": True}

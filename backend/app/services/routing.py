"""Resolve the approver from the live roster, never from form fields."""
import hmac
import re
import time
from uuid import uuid4

from app.services.firebase_service import firebase_service as fs
from app.services.mail import secret, signature

MANAGER = "pmknexasolutions@gmail.com"
LIFETIME = 14 * 86400


def team_lead(uid):
    from app.routes.teams import active, roster
    team = next((t for t in roster()["teams"] if uid in t["memberIds"]), None)
    leader = (team or {}).get("leaderId")
    if not leader or leader == uid or leader not in team["memberIds"]:
        return None
    person = fs.get_user(leader)
    if not active(person):
        return None
    mail = (person.get("email") or "").strip().lower()
    if mail == MANAGER or not re.fullmatch(r"[^\s,;<>@]+@[^\s,;<>@]+", mail):
        return None
    return person


def reply_state():
    return fs.db.collection("organization").document("lead_replies").get().to_dict() or {}


def route(uid):
    lead = team_lead(uid)
    return dict(leadUid=lead["uid"] if lead else "", noticeId=uuid4().hex,
                approverEmail=lead["email"].strip().lower() if lead else MANAGER,
                replyEnabled=bool(lead and secret() and reply_state().get("aud")),
                routedAt=int(time.time()))


def ticket(record, key):
    signed = signature("lead-reply:" + ":".join([key, record["noticeId"],
                       record["uid"], record["leadUid"], record["approverEmail"]]))
    return signed.replace("+","-").replace("/","_").rstrip("=")


def valid_reply(record, key, sender, proof):
    if (not record.get("leadUid") or not record.get("replyEnabled") or not secret()
            or record.get("status") != "Pending" or record.get("approverEmail") != sender
            or time.time() - record["routedAt"] > LIFETIME
            or not hmac.compare_digest(ticket(record,key).encode(), proof.encode())):
        return False
    current = team_lead(record["uid"])
    return bool(current and current["uid"] == record["leadUid"]
                and current["email"].strip().lower() == sender)

"""Manager-owned Google Workspace integration, independent of Gmail delivery."""
import base64
import json
import requests
from functools import partial
from datetime import datetime, timezone, timedelta
import hashlib
import hmac
from pathlib import Path
import re
import secrets
import time

from flask import request, g, abort, jsonify
from google.auth.transport.requests import Request
from google.oauth2 import id_token

from app.middleware.auth_middleware import require_auth
from app.routes.company import company, manager, MANAGER, collection, field, decide_as
from app.services.firebase_service import firebase_service as fs, is_admin_role
from app.services.http_client import http_session
from app.services.mail import secret, signature

SOURCES = Path(__file__).resolve().parents[1] / "google"
# Keep the adapter alive. Its destructor closes the underlying shared session.
_google_request = partial(Request(session=http_session), timeout=(3, 8))


def config():
    return collection("organization").document("workspace")


def settings():
    return config().get().to_dict() or {}


def storage_key(state):
    return signature("workspace-v1:" + state["instance"])


@company.post("/google/setup")
@require_auth
def setup():
    if not manager() or not secret():
        abort(403)
    code = secrets.token_urlsafe(32)
    collection("organization").document("workspace_pair").set({
        "digest": hashlib.sha256(code.encode()).hexdigest(),
        "until": time.time() + 1800, "uid": g.current_user["uid"]})
    source = "\n".join(p.read_text() for p in sorted(SOURCES.glob("*.gs")))
    return {"script": source.replace("__PAIR__", code),
            "manifest": (SOURCES / "appsscript.json").read_text()}


def google_identity(state=None):
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer ") or not secret():
        abort(403)
    if state is not None and not state.get("aud"):
        abort(403)
    try:
        claims = id_token.verify_oauth2_token(auth[7:], _google_request,
                                              audience=state["aud"] if state else None)
    except Exception:
        abort(403)
    if (claims.get("email", "").lower() != MANAGER or claims.get("email_verified") is not True
            or not isinstance(claims.get("aud"), str) or not claims.get("sub")):
        abort(403)
    if state and (claims["sub"] != state["sub"] or claims["aud"] != state["aud"]):
        abort(403)
    return claims


def owner(uid):
    person = fs.get_user(uid)
    if (not person or not is_admin_role(person.get("role")) or person.get("removedAt")
            or person.get("isActive", True) is not True or person.get("email", "").lower() != MANAGER):
        abort(403)
    return person


@company.post("/google/pair")
def pair():
    pairing = collection("organization").document("workspace_pair")
    snap = pairing.get()
    ticket = snap.to_dict() or {}
    if time.time() >= ticket.get("until", 0) or not hmac.compare_digest(
            ticket.get("digest", ""), hashlib.sha256(field("code", 80).encode()).hexdigest()):
        return {"error": "Pairing code expired. Copy a fresh Code.gs from DailyFlow."}, 403
    user = owner(ticket["uid"])
    claims = google_identity()
    old = settings()
    if claims["aud"] == (reply_config().get().to_dict() or {}).get("aud"):
        abort(409)
    if old.get("url") and claims["aud"] != old["aud"]:
        return {"error": "Use your original Workspace project to preserve storage access."}, 409
    state = dict(uid=user["uid"], aud=claims["aud"], sub=claims["sub"],
                 instance=old.get("instance") or secrets.token_hex(20))
    batch = fs.db.batch()
    batch.delete(pairing, option=fs.db.write_option(last_update_time=snap.update_time))
    batch.set(config(), {**old, **state})
    batch.commit()
    return {"key":storage_key(state)}


def addon_owner():
    state = settings()
    google_identity(state)
    return owner(state["uid"])


@company.post("/google/request")
@company.post("/google/decision")
def gmail_request():
    user = addon_owner()
    key = field("id", 32)
    if not re.fullmatch("[0-9a-f]{32}", key):
        abort(400)
    if request.path.endswith("/decision"):
        result = decide_as(key, user["uid"])
        if isinstance(result, tuple):
            return result
    item = collection("leave_requests").document(key).get().to_dict()
    if not item:
        return {"error":"This request no longer appears in active requests."}, 404
    return dict(item, id=key)


class StorageError(Exception):
    pass


@company.app_errorhandler(StorageError)
def storage_error(exc):
    return {"error":"Google storage could not be verified. Check the new Workspace deployment, Google permissions and private folder access."}, 503


def valid_url(url):
    return bool(re.fullmatch(r"https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec",url))


def remote(operation, state=None, **kwargs):
    state = state or settings()
    url = state.get("url","")
    if not valid_url(url) or not secret():
        raise StorageError()
    if operation!="setup" and not hmac.compare_digest(
            state.get("binding",""), signature("storage:"+url+":"+state["instance"])):
        raise StorageError()
    key = storage_key(state).encode()
    def mac(text):
        return base64.b64encode(hmac.digest(key,text.encode(),"sha256")).decode()
    nonce = secrets.token_hex(16)
    payload = json.dumps(dict(kwargs,op=operation,nonce=nonce,at=int(time.time()*1000),
                              sheet=state.get("sheet"),folder=state.get("folder")))
    try:
        res = http_session.post(url,json=dict(payload=payload,mac=mac(payload)),timeout=(4,18))
        res.raise_for_status()
        wrapped = res.json()
        content = wrapped["result"]
        if not hmac.compare_digest(wrapped["mac"],mac("response:"+content)):
            raise StorageError()
        answer = json.loads(content)
        if answer["nonce"] != nonce or not isinstance(answer["data"],dict):
            raise StorageError()
        return answer["data"]
    except (requests.RequestException, ValueError, KeyError, TypeError, AttributeError):
        raise StorageError() from None


def integration_status():
    state = settings()
    return {"paired": bool(state.get("aud")), "enabled": bool(state.get("url")),
            "sheet": state.get("sheet"), "folder": state.get("folder")}


@company.get("/google/status")
@require_auth
def google_status():
    if not manager():
        abort(403)
    return integration_status()


@company.post("/google/connect")
@require_auth
def storage_connect():
    if not manager():
        abort(403)
    state = settings()
    if not state.get("aud"):
        return {"error":"Run connectWorkspace in Apps Script first."}, 409
    url = field("url",512)
    if not valid_url(url):
        return {"error":"Use the new Workspace web app URL ending in /exec."}, 400
    info = remote("setup", state={**state, "url": url})
    if not all(isinstance(info.get(k),str) and re.fullmatch("[A-Za-z0-9_-]+", info[k])
               for k in ("sheet","folder")):
        raise StorageError()
    if any(state.get(k) and state[k]!=info[k] for k in ("sheet","folder")):
        return {"error":"Reconnect the original archive and folder to keep past records accessible."},409
    config().update({"sheet":info["sheet"], "folder":info["folder"], "url":url,
                     "binding":signature("storage:"+url+":"+state["instance"])})
    return integration_status()


def sheet_row(doc):
    record = dict(doc.to_dict(),id=doc.id)
    for hidden in ("noticeId","approverEmail","leadUid","routedAt","replyEnabled","resent"):
        record.pop(hidden,None)
    content = json.dumps(record,sort_keys=True,ensure_ascii=False)
    return [record.get(k,"") for k in ("id","name","email","kind","start","end","out",
            "back","reason","status","decidedAt")] + [content,signature("history:"+content)]


def archive():
    cutoff = datetime.now(timezone.utc) - timedelta(days=30)
    records = collection("leave_requests")
    work = []
    for snap in records.stream():
        r = snap.to_dict()
        if r.get("status") not in ("Approved","Declined") or not r.get("decidedAt"):
            continue
        eligible = (datetime.fromisoformat(r["decidedAt"]) <= cutoff and
                    r.get("decisionMail") == "Submitted" and not r.get("awaitingMail"))
        row = sheet_row(snap)
        marker = (collection("archive_queue").document(snap.id))
        if eligible or (marker.get().to_dict() or {}).get("verified") != row[-1]:
            work.append((snap, row, eligible, marker))
        if len(work)>=25:
            break
    if not work:
        return dict(verified=0,removed=0,more=False)
    actual = remote("archive",rows=[r for _,r,_,_ in work]).get("rows",[])
    if any(row not in actual for _,row,_,_ in work):
        raise StorageError()
    batch = fs.db.batch()
    removed = 0
    for snap,row,eligible,marker in work:
        if eligible:
            item = snap.to_dict()
            if item.get("kind") == "Leave" and item["status"] == "Approved":
                batch.set(collection("attendance_leave").document(snap.id),
                          {k:item[k] for k in ("uid","start","end")})
            batch.delete(records.document(snap.id),option=fs.db.write_option(last_update_time=snap.update_time))
            batch.delete(marker)
            removed += 1
        else:
            batch.set(marker,{"verified":row[-1]})
    batch.commit()
    return dict(verified=len(work),removed=removed,more=len(work)==25)


@company.get("/google/history")
@require_auth
def archived_requests():
    items = []
    all_records = manager()
    for content, proof in remote("history")["rows"]:
        if not isinstance(content,str) or not isinstance(proof,str) or not hmac.compare_digest(
                signature("history:"+content),proof):
            raise StorageError()
        row = json.loads(content)
        if all_records or row.get("uid")==g.current_user["uid"]:
            items.append(row)
    return {"items":sorted(items,key=lambda x:x["decidedAt"],reverse=True)}


@company.post("/google/maintenance")
def maintenance():
    if request.headers.get("X-DailyFlow-Manual") == "1":
        return manual()
    addon_owner()
    return perform()


@require_auth
def manual():
    if not manager():
        abort(403)
    return perform()


def perform():
    if not settings().get("url"):
        return {"more":False,"enabled":False}
    operation = field("operation",12)
    if operation=="archive":
        return archive()
    if operation=="migrate":
        return migrate()
    if operation=="trash":
        return trash()
    abort(400)


def upload(name, data):
    digest = hashlib.sha256(data).hexdigest()
    result = remote("putFile", name=name, bytes=base64.b64encode(data).decode())
    if (not re.fullmatch(r"[a-zA-Z0-9_-]+", result.get("id") or "")
            or result.get("digest") != digest or result.get("size") != len(data)):
        raise StorageError()
    return {"driveId": result["id"], "digest": digest, "chunks": []}


def download(meta):
    result = remote("getFile", id=meta["driveId"], digest=meta["digest"])
    try:
        data = base64.b64decode(result["bytes"], validate=True)
    except (TypeError, ValueError, KeyError):
        raise StorageError() from None
    if len(data) != meta["size"] or hashlib.sha256(data).hexdigest() != meta["digest"]:
        raise StorageError()
    return data


def migrate():
    files = collection("project_documents")
    parts = collection("project_file_parts")
    for snap in files.stream():
        meta = snap.to_dict()
        if meta.get("driveId") or not meta.get("chunks") or meta.get("path"):
            continue
        keys = meta["chunks"]
        refs = [parts.document(k) for k in keys]
        chunks = {d.id:d.to_dict()["data"] for d in fs.db.get_all(refs) if d.exists}
        if len(chunks) != len(keys) or any(k not in chunks for k in keys):
            raise StorageError()
        data = b"".join(chunks[k] for k in keys)
        if not data or len(data) != meta["size"]:
            raise StorageError()
        change = upload(meta["name"], data)
        batch = fs.db.batch()
        batch.update(files.document(snap.id), change,
                     option=fs.db.write_option(last_update_time=snap.update_time))
        for part in refs:
            batch.delete(part)
        batch.commit()
        return dict(moved=1, more=True)
    return dict(moved=0, more=False)


def trash():
    queue = collection("drive_trash")
    for snap in queue.stream():
        ack = remote("trash", id=snap.id, digest=snap.to_dict()["digest"])
        if ack.get("removed") != snap.id:
            raise StorageError()
        batch = fs.db.batch()
        batch.delete(queue.document(snap.id), option=fs.db.write_option(last_update_time=snap.update_time))
        batch.commit()
        return dict(removed=1, more=True)
    return dict(removed=0, more=False)


# Dedicated read-only Gmail script. Its OIDC audience cannot access storage,
# the manager's add-on routes or any other DailyFlow API.
def reply_config():
    return collection("organization").document("lead_replies")


@company.get("/google/replies/status")
@require_auth
def replies_status():
    if not manager():
        abort(403)
    return {"connected":bool((reply_config().get().to_dict() or {}).get("aud"))}


@company.post("/google/replies/setup")
@require_auth
def replies_setup():
    if not manager() or not secret():
        abort(403)
    code = secrets.token_urlsafe(32)
    collection("organization").document("replies_pair").set({
        "uid":g.current_user["uid"], "until":time.time()+1800,
        "digest":hashlib.sha256(code.encode()).hexdigest()})
    root = SOURCES.parent / "services"
    return {"script":(root / "replies.gs").read_text().replace("__PAIR__", code),
            "manifest":(root / "reply_manifest.json").read_text()}


@company.post("/google/replies/pair")
def replies_pair():
    ref = collection("organization").document("replies_pair")
    snap = ref.get()
    data = snap.to_dict() or {}
    if time.time() >= data.get("until",0) or not hmac.compare_digest(
            data["digest"], hashlib.sha256(field("code",80).encode()).hexdigest()):
        abort(403)
    owner(data["uid"])
    claims = google_identity()
    if claims["aud"] == settings().get("aud"):
        return {"error":"Create a separate Apps Script project for replies."},409
    batch = fs.db.batch()
    batch.delete(ref,option=fs.db.write_option(last_update_time=snap.update_time))
    batch.set(reply_config(),dict(uid=data["uid"],aud=claims["aud"],sub=claims["sub"]))
    batch.commit()
    return {"connected":True}


@company.post("/google/replies/decide")
def reply_decision():
    state = reply_config().get().to_dict() or {}
    google_identity(state)
    owner(state["uid"])
    key = field("id",32)
    command = field("command",8)
    if not re.fullmatch("[a-f0-9]{32}",key) or command not in ("APPROVE","REJECT"):
        abort(400)
    result = decide_as(key,None,reply=dict(sender=field("sender",254).lower(),
        proof=field("proof",43),status="Approved" if command=="APPROVE" else "Declined"))
    return {"processed":"mail" in result}

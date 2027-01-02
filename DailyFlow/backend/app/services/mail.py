"""Send signed notifications to the manager's Google Apps Script web app."""
import base64
import hmac
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import time

import requests

from app.services.firebase_service import firebase_service as fs
from app.services.http_client import http_session


def secret():
    return os.getenv("DAILYFLOW_MAIL_SECRET", "")


def setup_script():
    if not secret():
        return None
    source = Path(__file__).with_name("dailyflow.gs").read_text(encoding="utf-8")
    return source.replace("__PAIRING_KEY__", secret())


def setting():
    return fs.db.collection("organization").document("mail")


def signature(value):
    return base64.b64encode(hmac.digest(secret().encode(), value.encode(), "sha256")).decode()


def endpoint():
    if not secret():
        return None
    data = setting().get().to_dict() or {}
    url = data.get("url", "")
    if url and hmac.compare_digest(signature("endpoint:" + url), data.get("proof", "")):
        return url
    return None


def configured():
    return private_active() or bool(endpoint())


def submit(url, message, checking=False):
    nonce = secrets.token_hex(16)
    payload = json.dumps(dict(message, nonce=nonce, time=int(time.time()*1000)))
    try:
        response = http_session.post(url, timeout=(3, 12),
                                 json={"payload": payload, "mac": signature(payload)})
        if checking and getattr(response, "status_code", 0) in (401, 403):
            raise ConnectionError("Google denied access to this web app. Check its access settings or select Private script.")
        if checking and "Script function not found: doPost" in getattr(response, "text", ""):
            raise ConnectionError(
                "Google could not find doPost. Click Copy web app script, replace all of Code.gs, "
                "save and deploy a new version. Then verify this URL again."
            )
        result = response.json()
        return (response.ok and isinstance(result, dict) and result.get("ok") is True
                and hmac.compare_digest(signature("confirmed:" + nonce), result.get("proof", "")))
    except (requests.RequestException, ValueError, TypeError):
        return False


def connect(url):
    if not secret() or not re.fullmatch(r"https://script\.google\.com/macros/s/[a-zA-Z0-9_-]+/exec", url):
        return False
    if not submit(url, {"check": True}, checking=True):
        return False
    setting().set({"url": url, "proof": signature("endpoint:" + url)})
    return True


def send_notification(recipient, subject, text, key):
    if private_active():
        return "Queued"
    url = endpoint()
    if not url:
        return "Not configured"
    if not re.fullmatch(r"[^\s@,;<>]+@[^\s@,;<>]+", recipient):
        return "Invalid address"
    message = dict(to=recipient, subject=subject, text=text, id=key)
    return "Submitted" if submit(url, message) else "Unconfirmed"


def private_script():
    if not secret():
        return None
    instance = secrets.token_hex(16)
    token = instance + "." + signature("private:" + instance)
    source = Path(__file__).with_name("private_mail.gs").read_text(encoding="utf-8")
    return source.replace("__WORKER_KEY__", token)


def revoked(instance):
    # Reject exposed workers without storing credentials.
    return hashlib.sha256(instance.encode()).hexdigest() in {
        "91d96afc20d1e5ab2d089defca94d9c4f1d90b8c29010fda30c7afcaed967447",
        "d8bff00325d75c20be85f3d432012b049d3cc793d95815a2067798387f52b7f7",
    }


def private_active():
    if not secret():
        return False
    data = setting().get().to_dict() or {}
    return bool(data.get("worker") and not revoked(data["worker"]) and data.get("lastSeen", 0) > time.time() - 1200)


def authorize_worker(auth, action):
    if not secret() or not auth.startswith("Bearer "):
        return False
    instance, _, key = auth[7:].partition(".")
    if not re.fullmatch("[0-9a-f]{32}", instance) or revoked(instance) or not hmac.compare_digest(
            key.encode(), signature("private:" + instance).encode()):
        return False
    ref = setting()
    if action == "install":
        ref.set({"worker": instance, "lastSeen": int(time.time())})
        return True
    snap = ref.get()
    if (snap.to_dict() or {}).get("worker") != instance:
        return False
    if action == "poll":
        ref.update({"lastSeen": int(time.time())},
                   option=fs.db.write_option(last_update_time=snap.update_time))
    return True

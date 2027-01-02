"""Member recovery. Firebase delivers and redeems the link directly."""
import hashlib
import os
import re
import time
from collections import OrderedDict
from threading import Lock

import requests
from firebase_admin.auth import UserNotFoundError
from firebase_admin.exceptions import FirebaseError
from google.api_core.exceptions import GoogleAPIError
from flask import current_app, request

from app.routes.auth import auth_bp
from app.middleware.rate_limit import client_ip
from app.services.firebase_service import firebase_service as fs
from app.services.http_client import http_session

# Pin the public Firebase web configuration to the DailyFlow project.
WEB_KEY_SHA256 = "88ced4d28baa29aa4c00fddeaed76e71a191818517f2e6afede082716c64c287"
SENT = {"message": "If this is an active member account, check your inbox and spam folder for a reset link."}
_locks = Lock()
_windows = OrderedDict()


def limited(identity, limit, seconds):
    now = time.monotonic()
    key = hashlib.sha256(identity.encode()).digest()
    with _locks:
        until, count = _windows.get(key, (0, 0))
        if now >= until:
            until, count = now + seconds, 0
        _windows[key] = (until, count + 1)
        _windows.move_to_end(key)
        if len(_windows) > 4096:
            _windows.popitem(last=False)
        return count >= limit


@auth_bp.post("/forgot-password")
def forgot_password():
    body = request.get_json(silent=True)
    email = body.get("email") if isinstance(body, dict) else None
    if not isinstance(email, str) or len(email)>254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip()):
        return {"error":"Enter your registered email address."}, 400
    email = email.strip().lower()
    key = os.getenv("FIREBASE_WEB_API_KEY") or body.get("webKey")
    if not isinstance(key, str) or (not os.getenv("FIREBASE_WEB_API_KEY") and
            hashlib.sha256(key.encode()).hexdigest() != WEB_KEY_SHA256):
        return {"error":"Password recovery is temporarily unavailable."}, 503
    if limited("ip:"+client_ip(), 30, 60):
        return {"error":"Too many requests. Please wait one minute."}, 429
    if limited("email:"+email, 1, 60):
        return SENT, 202
    try:
        account = fs.auth.get_user_by_email(email)
        profile = fs.get_user(account.uid)
        if (account.disabled or not profile or profile.get("role") != "member"
                or profile.get("isActive", True) is not True or profile.get("removedAt")
                or (profile.get("email") or "").lower() != email
                or (account.email or "").lower() != email):
            return SENT, 202
        response = http_session.post(
            "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode",
            params={"key":key}, json={"requestType":"PASSWORD_RESET","email":account.email},
            timeout=(3,8), allow_redirects=False)
        if not response.ok or getattr(response, "is_redirect", False):
            current_app.logger.warning("Firebase recovery service returned HTTP %s", response.status_code)
            return {"error":"Unable to request a reset link. Try again in a few minutes."}, 503
    except UserNotFoundError:
        pass
    except (FirebaseError, GoogleAPIError, requests.RequestException, ValueError):
        return {"error":"Unable to request a reset link. Try again in a few minutes."}, 503
    return SENT, 202

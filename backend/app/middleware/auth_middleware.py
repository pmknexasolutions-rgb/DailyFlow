from functools import wraps
from typing import Callable

from flask import g, jsonify, request

from app.services.firebase_service import firebase_service, is_admin_role


def _extract_bearer_token() -> str | None:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return None
    token = auth_header.split(" ", 1)[1].strip()
    return token or None


def require_firebase_token(fn: Callable) -> Callable:
    """Verify Firebase ID token and attach decoded claims to flask.g."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        token = _extract_bearer_token()
        if not token:
            return jsonify({"error": "Missing or invalid Authorization header"}), 401

        try:
            decoded = firebase_service.verify_id_token(token, check_revoked=True)
        except Exception:
            return jsonify({"error": "Invalid or expired Firebase ID token"}), 401

        g.decoded_token = decoded
        g.auth_uid = decoded.get("uid", "")
        return fn(*args, **kwargs)

    return wrapper


def require_auth(fn: Callable) -> Callable:
    """Verify Firebase ID token and load the user's current Firestore profile & role."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        token = _extract_bearer_token()
        if not token:
            return jsonify({"error": "Missing or invalid Authorization header"}), 401

        try:
            decoded = firebase_service.verify_id_token(token, check_revoked=True)
        except Exception:
            return jsonify({"error": "Invalid or expired Firebase ID token"}), 401

        uid = decoded.get("uid")
        if not uid:
            return jsonify({"error": "Invalid token payload"}), 401

        user = firebase_service.get_user(uid, use_cache=False)
        if not user:
            return jsonify({"error": "User profile not found in Firestore"}), 404

        if user.get("isActive", True) is not True:
            return jsonify({"error": "Account is deactivated"}), 403

        if user.get("removedAt"):
            return jsonify({"error": "Account is archived"}), 403

        g.decoded_token = decoded
        g.current_user = user
        g.auth_uid = uid
        g.auth_role = user.get("role", "member")
        return fn(*args, **kwargs)

    return wrapper


def require_manager(fn: Callable) -> Callable:
    """Ensure the authenticated user has an administrator/manager role."""

    @wraps(fn)
    @require_auth
    def wrapper(*args, **kwargs):
        if not is_admin_role(g.current_user.get("role")):
            return jsonify({"error": "Administrator privileges required"}), 403
        return fn(*args, **kwargs)

    return wrapper


require_admin = require_manager

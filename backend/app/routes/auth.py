from flask import Blueprint, g, jsonify, request

from app.middleware.auth_middleware import require_auth, require_firebase_token
from app.services.firebase_service import firebase_service

auth_bp = Blueprint("auth", __name__)


@auth_bp.route("/register", methods=["POST"])
@require_firebase_token
def register():
    """Create a member profile in Firestore for a newly registered Firebase user.

    Public registration always assigns role='member' and ignores any client-supplied role.
    """
    decoded = g.decoded_token
    uid = decoded.get("uid")
    email = decoded.get("email") or ""
    body = request.get_json(silent=True) or {}

    if not isinstance(body, dict) or not isinstance(body.get("name", ""), str):
        return {"error": "Invalid profile"}, 400
    name = (body.get("name") or decoded.get("name") or email.split("@")[0] or "").strip()
    if not name or len(name) > 120:
        return jsonify({"error": "Name is required"}), 400
    if not email:
        return jsonify({"error": "Email is required in Firebase token"}), 400

    user = firebase_service.create_member_user(uid=uid, name=name, email=email)
    if not user or user.get("removedAt") or user.get("isActive", True) is not True:
        return {"error": "Account unavailable"}, 403
    return jsonify({"user": user}), 201


@auth_bp.route("/login", methods=["POST"])
@require_firebase_token
def login():
    """Verify Firebase ID token and return the user's Firestore profile and role."""
    uid = g.decoded_token.get("uid")
    user = firebase_service.get_user(uid)
    if not user:
        return jsonify({"error": "User profile not found. Please complete registration."}), 404
    if user.get("isActive", True) is not True or user.get("removedAt"):
        return jsonify({"error": "Account is deactivated"}), 403

    return jsonify({"user": user}), 200


@auth_bp.route("/profile", methods=["GET"])
@require_auth
def profile():
    """Return the authenticated user's profile."""
    return jsonify({"user": g.current_user}), 200

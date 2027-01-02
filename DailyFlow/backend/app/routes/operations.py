"""Business registers. Orders are commitments, not ledger entries."""

from flask import Blueprint, g, request
from google.api_core.exceptions import AlreadyExists
from werkzeug.exceptions import BadRequest
from app.middleware.auth_middleware import require_auth
from app.routes.accounting import text, token, day, money, private, invalid, authorized
from app.services.cache import invalidate_operations_views, operations_cache
from app.services.firebase_service import firebase_service as fs, utc_now_iso

operations = Blueprint("operations", __name__)
operations.after_request(private)
operations.register_error_handler(BadRequest, invalid)

STAGES = {
    "buying": ["Draft", "Ordered", "Received", "Cancelled"],
    "selling": ["Draft", "Confirmed", "Delivered", "Cancelled"],
    "manufacturing": ["Planned", "In production", "Completed", "Cancelled"],
    "quality": ["Pending", "Passed", "Failed", "Rework"],
    "stock": ["In", "Out"],
    "support": ["Open", "In progress", "Resolved", "Closed"],
}


@operations.route("/<section>", methods=["GET", "POST"])
@require_auth
def register(section):
    if section not in STAGES:
        return {"error": "Unknown register"}, 404
    user = g.current_user
    admin = authorized()
    if not admin and (section != "support" or user.get("removedAt")):
        return {"error": "Administrator required."}, 403
    col = fs.db.collection("erp_" + section)
    if request.method in ("GET", "HEAD"):
        scope = "admin" if admin else "user:" + user["uid"]
        cache_key = f"{section}:{id(fs._db)}:{scope}"
        generation = operations_cache.generation
        cached = operations_cache.get(cache_key)
        if cached is not None:
            return cached
        query = col if admin else col.where("by", "==", user["uid"])
        rows = [dict(s.to_dict(), id=s.id) for s in query.stream()]
        payload = {
            "items": sorted(rows, key=lambda x: x["createdAt"], reverse=True),
            "stages": STAGES[section],
        }
        operations_cache.set(cache_key, payload, generation=generation)
        return payload
    key = token()
    ref = col.document(key)
    snap = ref.get()
    stage = text("stage", 30)
    if stage not in STAGES[section]:
        raise BadRequest("Check status.")
    if request.json.get("update"):
        if not admin or section == "stock":
            return {"error": "Status changes are restricted."}, 403
        if not snap.exists:
            return {"error": "Record unavailable."}, 404
        if snap.get("stage") != text("previous", 30):
            return {"error": "Status has changed. Refresh first."}, 409
        ref.update(
            dict(
                stage=stage,
                updatedAt=utc_now_iso(),
                updatedBy=user["uid"],
                response=text("response", 500, False),
            ),
            option=fs.db.write_option(last_update_time=snap.update_time),
        )
        invalidate_operations_views(section)
        return {"id": key}
    row = dict(
        title=text("title", 120),
        note=text("note", 500, False),
        date=day("date"),
        stage=stage,
        by=user["uid"],
        createdAt=utc_now_iso(),
    )
    if section == "support":
        row.update(owner=user.get("email", ""), stage="Open")
    else:
        row["detail"] = text("detail", 120)
        if section != "quality":
            qty = text("quantity", 9)
            if not qty.isascii() or not qty.isdigit() or int(qty) < 1:
                raise BadRequest("Use a positive whole quantity.")
            row["quantity"] = int(qty)
        if section in ("buying", "selling"):
            row["amount"] = money()
        if section == "stock":
            row["detail"] = row["detail"].upper()
    if snap.exists:
        if snap.get("by") == user["uid"] and all(
            snap.to_dict().get(k) == v for k, v in row.items() if k != "createdAt"
        ):
            return {"id": key}
        return {"error": "Reference used. Refresh first."}, 409
    try:
        ref.create(row)
    except AlreadyExists:
        return {"error": "Already saved. Refresh first."}, 409
    invalidate_operations_views(section)
    return {"id": key}, 201

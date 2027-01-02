"""Private cash book and receivables. Monetary amounts are integer paise."""

from datetime import date, datetime, timedelta, timezone
import re
import time

from flask import Blueprint, g, request
from google.api_core.exceptions import AlreadyExists
from werkzeug.exceptions import BadRequest

from app.routes.company import manager
from app.services import claims
from app.services.cache import accounting_cache, invalidate_accounting_views
from app.middleware.auth_middleware import require_auth
from app.services.firebase_service import firebase_service as fs, utc_now_iso

accounting = Blueprint("accounting", __name__)
IST = timezone(timedelta(hours=5, minutes=30))


@accounting.after_request
def private(response):
    response.headers["Cache-Control"] = "private, no-store"
    return response


@accounting.errorhandler(BadRequest)
def invalid(error):
    return {"error": error.description}, 400


def text(key, limit, required=True):
    data = request.get_json(silent=True)
    value = data.get(key, "") if isinstance(data, dict) else None
    if (
        not isinstance(value, str)
        or len(value) > limit
        or "\x00" in value
        or (required and not value.strip())
    ):
        raise BadRequest(f"Check {key} (maximum {limit} characters).")
    return value.strip()


def day(key):
    value = text(key, 10)
    try:
        if date.fromisoformat(value).isoformat() == value:
            return value
    except ValueError:
        pass
    raise BadRequest("Choose a valid date.")


def token():
    key = text("requestId", 32)
    if not re.fullmatch("[a-f0-9]{32}", key):
        raise BadRequest("Invalid request reference.")
    return key


def money():
    amount = text("amount", 14)
    if not re.fullmatch(r"[0-9]{1,10}(?:\.[0-9]{1,2})?", amount):
        raise BadRequest("Enter a positive amount with up to two decimal places.")
    rupees, _, fraction = amount.partition(".")
    paise = int(rupees) * 100 + int(fraction.ljust(2, "0"))
    if not paise:
        raise BadRequest("Enter an amount greater than zero.")
    return paise


def entry():
    paise = money()
    when = day("date")
    if when > datetime.now(IST).date().isoformat():
        raise BadRequest("Choose today or a past date.")
    return dict(
        requestId=token(),
        amount=paise,
        date=when,
        by=g.current_user["uid"],
        createdAt=utc_now_iso(),
        note=text("note", 300, False),
    )


def authorized():
    return g.current_user.get("role") == "admin" and not g.current_user.get("removedAt")


def same(a, b):
    return all(
        a.get(k) == v for k, v in b.items() if k not in ("createdAt", "payments")
    )


@accounting.route("", methods=["GET", "POST"])
@require_auth
def books():
    if not authorized():
        return {"error": "Administrator access required."}, 403
    col = fs.db.collection("accounting")
    if request.method in ("GET", "HEAD"):
        can_review = manager()
        cache_key = f"books:{id(fs._db)}:{can_review}"
        generation = accounting_cache.generation
        cached = accounting_cache.get(cache_key)
        if cached is not None:
            return cached
        records = [dict(s.to_dict(), id=s.id) for s in col.stream()]
        for row in records:
            if not can_review:
                row.pop("upi", None)
            if row.get("claimName"):
                row["claimStatus"] = claims.status(row)
            if "receipts" in row:
                row["receipts"] = receipt_list(row)
        payload = {
            "canReview": can_review,
            "items": sorted(
                records, key=lambda r: (r["date"], r["createdAt"]), reverse=True
            ),
        }
        accounting_cache.set(cache_key, payload, generation=generation)
        return payload
    return create_record(text("kind", 10))


@accounting.route("/mine", methods=["GET", "POST"])
@require_auth
def submissions():
    user = g.current_user
    if user.get("role") != "member" or user.get("removedAt"):
        return {"error": "Active member account required."}, 403
    allowed = ("invoice", "bill")
    if request.method == "POST":
        kind = text("kind", 10)
        if kind not in allowed:
            return {"error": "Members can only add bills and invoices."}, 403
        return create_record(kind)

    records = []
    for snap in fs.db.collection("accounting").where("by", "==", user["uid"]).stream():
        row = snap.to_dict()
        if row["kind"] not in allowed:
            continue
        # Show settlement totals without disclosing admin payment notes or audit data.
        view = {
            k: row[k]
            for k in (
                "kind",
                "title",
                "amount",
                "number",
                "client",
                "date",
                "due",
                "note",
                "category",
                "createdAt",
            )
            if k in row
        }
        view.update(
            id=snap.id,
            receipts=receipt_list(row),
            void=bool(row.get("void")),
            payments=[
                {"amount": p["amount"]} for p in row["payments"] if not p.get("void")
            ],
        )
        if row.get("claimName"):
            view.update(
                claimName=row["claimName"],
                claimStatus=claims.status(row),
                decision=row["decision"],
                upi=row["upi"],
                reason=row.get("reason", ""),
            )
            view["payments"] = [
                {k: p[k] for k in ("amount", "date", "method", "transaction")}
                for p in row["payments"]
                if not p.get("void")
            ]
        records.append(view)
    return {
        "items": sorted(
            records, key=lambda r: (r["date"], r["createdAt"]), reverse=True
        )
    }


def create_record(kind):
    col = fs.db.collection("accounting")
    if kind not in ("income", "expense", "invoice", "bill", "asset"):
        raise BadRequest("Choose a valid entry type.")
    item = dict(entry(), kind=kind, title=text("title", 120))
    key = item["requestId"]
    if kind in ("expense", "bill"):
        item["category"] = text("category", 20, False) or "Operating cost"
        if item["category"] not in ("Operating cost", "Cost of sales"):
            raise BadRequest("Choose an expense category.")
    if kind == "asset":
        item.update(
            category=text("category", 50), custodian=text("custodian", 100, False)
        )
    if kind in ("invoice", "bill"):
        number = text("number", 32).upper()
        if not re.fullmatch("[A-Z0-9][A-Z0-9._/-]{0,31}", number):
            raise BadRequest(
                "Use letters, digits, dots, hyphens, slashes or underscores in the invoice number."
            )
        key = ("inv-" if kind == "invoice" else "bill-") + number.replace("/", "~")
        item.update(
            number=number, client=text("client", 120), due=day("due"), payments=[]
        )
        if item["due"] < item["date"]:
            raise BadRequest("Payment cannot be due before the invoice date.")
    if kind == "bill" and not authorized():
        upi = text("upi", 100, False)
        if upi and not re.fullmatch(r"[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+", upi):
            raise BadRequest(
                "Check your UPI ID or leave it blank for bank transfer or cash."
            )
        user = g.current_user
        item.update(
            claimName=user.get("name") or user["email"],
            claimEmail=user["email"],
            upi=upi,
        )
    ref = col.document(key)
    previous = ref.get().to_dict()
    if previous:
        if same(previous, item):
            return {"id": key}
        return {"error": "This reference already exists. Check your records."}, 409
    if item.get("claimName"):
        item.update(decision="Pending", **claims.notification())
    try:
        if kind in ("invoice", "bill"):
            # Numbered documents use the reference as their key. Reserve the
            # caller's request ID atomically too, even if the number changes.
            request_id = item["requestId"]
            if any(s.get("by") == item["by"] and s.get("kind") == kind
                   for s in col.where("requestId", "==", request_id).stream()):
                return {"error": "Request reference already used."}, 409
            guard = fs.db.collection("accounting_requests").document(
                f"{kind}:{item['by']}:{request_id}"
            )
            batch = fs.db.batch()
            batch.create(guard, {"record": key})
            batch.create(ref, item)
            batch.commit()
        else:
            ref.create(item)
    except AlreadyExists:
        return {"error": "This reference was just saved. Refresh first."}, 409
    invalidate_accounting_views()
    if item.get("claimName"):
        claims.deliver(ref, item)
    return {"id": key}, 201


@accounting.post("/<key>/<operation>")
@require_auth
def amend(key, operation):
    if not authorized():
        return {"error": "Administrator access required."}, 403
    ref = fs.db.collection("accounting").document(key)
    snap = ref.get()
    record = snap.to_dict()
    claim = bool(record and record.get("claimName"))
    if claim and (not manager() or record["by"] == g.current_user["uid"]):
        return {
            "error": "Only the designated manager can review or settle this claim."
        }, 403
    if claim and operation == "retry":
        if record["claimMail"] in ("Queued", "Submitted"):
            return {"error": "Email already accepted."}, 409
        now = time.time()
        if record["claimMail"] == "Pending" and now - record.get("claimAttemptAt", 0) < 60:
            return {"error": "Email delivery already in progress."}, 409
        ref.update({"claimMail": "Pending", "claimAttemptAt": now},
                   option=fs.db.write_option(last_update_time=snap.update_time))
        invalidate_accounting_views()
        return {"mail": claims.deliver(ref, record)}
    if not record or operation not in (
        ("payment", "void", "approve", "reject") if claim else ("payment", "void")
    ):
        return {"error": "Unknown record."}, 404
    if record.get("void"):
        return {"error": "This record was already voided."}, 409
    payments = record.get("payments", [])
    if operation in ("approve", "reject"):
        if record["decision"] != "Pending":
            return {"error": "This claim already has a decision."}, 409
        patch = dict(
            decision="Approved" if operation == "approve" else "Rejected",
            reason=text("reason", 250) if operation == "reject" else "",
            decidedBy=g.current_user["uid"],
            decidedAt=utc_now_iso(),
        )
    elif operation == "payment":
        if claim and record["decision"] != "Approved":
            return {"error": "Approve the claim before recording a payment."}, 409
        if record["kind"] not in ("invoice", "bill"):
            raise BadRequest("Choose an invoice or bill.")
        payment = entry()
        if claim:
            method = text("method", 20)
            if method not in ("UPI", "Bank transfer", "Cash"):
                raise BadRequest("Choose a payment method.")
            transaction = text("transaction", 80, method != "Cash")
            payment.update(method=method, transaction=transaction)
        for old in payments:
            if old["requestId"] == payment["requestId"]:
                if same(old, payment):
                    return {"id": key}
                return {"error": "Payment reference already used."}, 409
        if (
            claim
            and transaction
            and any(
                not p.get("void")
                and p["transaction"].casefold() == transaction.casefold()
                for p in payments
            )
        ):
            return {"error": "Transaction already recorded for this claim."}, 409
        paid = sum(p["amount"] for p in payments if not p.get("void"))
        if (
            payment["date"] < record["date"]
            or paid + payment["amount"] > record["amount"]
        ):
            raise BadRequest("Check the document date and remaining balance.")
        patch = {"payments": [*payments, payment]}
    else:
        audit = dict(
            by=g.current_user["uid"], at=utc_now_iso(), reason=text("reason", 160)
        )
        payment_id = text("paymentId", 32, False)
        if payment_id:
            part = next((p for p in payments if p["requestId"] == payment_id), None)
            if not part or part.get("void"):
                return {"error": "Payment is unavailable."}, 409
            part["void"] = audit
            patch = {"payments": payments}
        else:
            if any(not p.get("void") for p in payments):
                return {"error": "Void its payments before voiding this document."}, 409
            patch = {"void": audit}
    if claim:
        patch.update(claims.notification())
    ref.update(patch, option=fs.db.write_option(last_update_time=snap.update_time))
    invalidate_accounting_views()
    if claim:
        claims.deliver(ref, {**record, **patch})
    return {"id": key}


def receipt_list(row):
    return [
        {k: file[k] for k in ("id", "name", "size", "uploadedAt", "role")}
        for file in row.get("receipts", [])
    ]


@accounting.post("/<key>/receipts")
@accounting.get("/<key>/receipts/<receipt_id>")
@require_auth
def receipts(key, receipt_id=None):
    from io import BytesIO
    from hashlib import sha256
    from uuid import uuid4
    from flask import send_file
    from werkzeug.utils import secure_filename
    from google.api_core.exceptions import FailedPrecondition
    from app.routes import workspace
    from app.routes.documents import LIMIT, valid_file
    from app.routes.teams import queue_trash

    user = g.current_user
    ref = fs.db.collection("accounting").document(key)
    snap = ref.get()
    bill = snap.to_dict() or {}
    owner = (
        user.get("role") == "member"
        and not user.get("removedAt")
        and bill.get("by") == user["uid"]
    )
    if bill.get("kind") != "bill" or not (authorized() or owner):
        return {"error": "Bill unavailable."}, 404
    files = bill.get("receipts", [])
    if receipt_id:
        meta = next((f for f in files if f["id"] == receipt_id), None)
        if not meta:
            return {"error": "Receipt unavailable."}, 404
        try:
            raw = workspace.download(meta)
        except workspace.StorageError:
            return {"error": "Could not retrieve the receipt from Drive."}, 503
        response = send_file(
            BytesIO(raw),
            as_attachment=True,
            download_name=meta["name"],
            mimetype="application/octet-stream",
        )
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    if bill.get("void"):
        return {"error": "Cannot attach files to a voided bill."}, 409
    upload = request.files.get("file")
    name = secure_filename(upload.filename or "") if upload else ""
    ext = name.rpartition(".")[2].lower()
    raw = upload.read(LIMIT + 1) if upload else b""
    if ext == "jpeg":
        ext = "jpg"
    if ext not in ("jpg", "png", "pdf") or not valid_file(ext, raw):
        raise BadRequest("Choose a PDF, JPG or PNG up to 5 MiB.")
    if "." not in name or len(name) > 150:
        name = "receipt." + ext
    digest = sha256(raw).hexdigest()
    for f in files:
        if f["digest"] == digest:
            return {"id": f["id"]}
    if len(files) >= 20:
        return {"error": "This bill already has 20 attachments."}, 409
    try:
        meta = workspace.upload(key + "-" + name, raw)
    except workspace.StorageError:
        return {
            "error": "Could not upload to Google Drive. Check the Workspace connection and retry."
        }, 503
    meta.update(
        id=uuid4().hex,
        name=name,
        size=len(raw),
        uploadedAt=utc_now_iso(),
        by=user["uid"],
        role=user["role"],
    )
    try:
        ref.update(
            {"receipts": [*files, meta]},
            option=fs.db.write_option(last_update_time=snap.update_time),
        )
        invalidate_accounting_views()
    except FailedPrecondition:
        batch = fs.db.batch()
        queue_trash(batch, meta)
        batch.commit()
        return {"error": "The bill changed. Refresh and retry the upload."}, 409
    return {"id": meta["id"]}, 201


@accounting.get("/reimbursements")
@require_auth
def reimbursement_overview():
    if not authorized() or not manager():
        return {"error": "Manager access required."}, 403
    cache_key = f"reimb:{id(fs._db)}"
    generation = accounting_cache.generation
    cached = accounting_cache.get(cache_key)
    if cached is not None:
        return cached
    rows = []
    for snap in fs.db.collection("accounting").where("kind", "==", "bill").stream():
        row = snap.to_dict()
        if row.get("claimName") and not row.get("void"):
            rows.append(
                dict(
                    claimStatus=claims.status(row),
                    decision=row["decision"],
                    amount=row["amount"],
                    payments=[{"amount": claims.paid(row)}],
                )
            )
    payload = {"items": rows}
    accounting_cache.set(cache_key, payload, generation=generation)
    return payload

"""Private cash book and receivables. Monetary amounts are integer paise."""

from datetime import date, datetime, timedelta, timezone
import re

from flask import Blueprint, g, request
from google.api_core.exceptions import AlreadyExists
from werkzeug.exceptions import BadRequest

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
    if request.method == "GET":
        records = [dict(s.to_dict(), id=s.id) for s in col.stream()]
        return {
            "items": sorted(
                records, key=lambda r: (r["date"], r["createdAt"]), reverse=True
            )
        }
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
            void=bool(row.get("void")),
            payments=[
                {"amount": p["amount"]} for p in row["payments"] if not p.get("void")
            ],
        )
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
    ref = col.document(key)
    previous = ref.get().to_dict()
    if previous:
        if same(previous, item):
            return {"id": key}
        return {"error": "This reference already exists. Check your records."}, 409
    try:
        ref.create(item)
    except AlreadyExists:
        return {"error": "This reference was just saved. Refresh first."}, 409
    return {"id": key}, 201


@accounting.post("/<key>/<operation>")
@require_auth
def amend(key, operation):
    if not authorized():
        return {"error": "Administrator access required."}, 403
    ref = fs.db.collection("accounting").document(key)
    snap = ref.get()
    record = snap.to_dict()
    if not record or operation not in ("payment", "void"):
        return {"error": "Unknown record."}, 404
    if record.get("void"):
        return {"error": "This record was already voided."}, 409
    payments = record.get("payments", [])
    if operation == "payment":
        if record["kind"] not in ("invoice", "bill"):
            raise BadRequest("Choose an invoice or bill.")
        payment = entry()
        for old in payments:
            if old["requestId"] == payment["requestId"]:
                if same(old, payment):
                    return {"id": key}
                return {"error": "Payment reference already used."}, 409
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
    ref.update(patch, option=fs.db.write_option(last_update_time=snap.update_time))
    return {"id": key}

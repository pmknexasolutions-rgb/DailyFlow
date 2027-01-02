"""Current reimbursement status and its Gmail delivery state."""

from uuid import uuid4
import re
import time
from app.services import mail
from app.services.cache import invalidate_accounting_views
from app.services.routing import MANAGER
from app.services.firebase_service import firebase_service as fs


def paid(row):
    return sum(p["amount"] for p in row["payments"] if not p.get("void"))


def status(row):
    if row.get("void"):
        return "Void"
    if row["decision"] != "Approved":
        return row["decision"]
    amount = paid(row)
    if amount == row["amount"]:
        return "Completed"
    return "Partially paid" if amount else "Approved"


def notification():
    return dict(
        claimJob="claim-" + uuid4().hex, claimMail="Pending", awaitingClaim=False,
        claimAttemptAt=time.time(),
    )


def message(row):
    state = status(row)
    recipient = MANAGER if state == "Pending" else row["claimEmail"]
    if not re.fullmatch(r"[^\s@,;<>]+@[^\s@,;<>]+", recipient):
        raise ValueError("Invalid address")
    amount = paid(row)
    body = f"{row['claimName']} · {row['number']} · {row['date']}\n{row['title']}\nClaim amount ₹{row['amount']/100:,.2f}\nStatus · {state}"
    if state == "Rejected":
        body += "\nReason · " + row["reason"]
    if row["decision"] == "Approved" and not row.get("void"):
        body += f"\nPaid ₹{amount/100:,.2f}\nBalance ₹{(row['amount']-amount)/100:,.2f}"
    body += "\n\nOpen DailyFlow to review the current details and receipts.\nhttps://dailyflow-nine-kappa.vercel.app/accounting/payables"
    return dict(
        id=row["claimJob"],
        to=recipient,
        subject="DailyFlow · Reimbursement · " + state,
        text=body,
    )


def deliver(ref, row):
    # A notification failure must never cause a successful payment to be resubmitted.
    try:
        job = message(row)
        result = mail.send_notification(
            job["to"], job["subject"], job["text"], job["id"]
        )
    except Exception:
        result = "Unconfirmed"
    try:
        snap = ref.get()
        if snap.get("claimJob") == row["claimJob"]:
            ref.update(
                dict(claimMail=result, awaitingClaim=result == "Queued"),
                option=fs.db.write_option(last_update_time=snap.update_time),
            )
            invalidate_accounting_views()
    except Exception:
        return "Unconfirmed"
    return result


def queued(limit):
    jobs = []
    if limit > 0:
        for snap in (
            fs.db.collection("accounting").where("awaitingClaim", "==", True).stream()
        ):
            jobs.append(message(snap.to_dict()))
            if len(jobs) >= limit:
                break
    return jobs


def acknowledge(job, action):
    for snap in fs.db.collection("accounting").where("claimJob", "==", job).stream():
        if snap.get("awaitingClaim"):
            fs.db.collection("accounting").document(snap.id).update(
                dict(
                    awaitingClaim=False,
                    claimMail="Submitted" if action == "sent" else "Failed",
                ),
                option=fs.db.write_option(last_update_time=snap.update_time),
            )
            invalidate_accounting_views()
    return {"ok": True}

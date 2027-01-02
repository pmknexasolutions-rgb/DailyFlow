"""Shared, closed-loop journeys for the local runner and isolated Locust fixture."""
from datetime import date, timedelta
from uuid import uuid4

TODAY = date.today()
DAY = TODAY.isoformat()
DUE = (TODAY + timedelta(days=7)).isoformat()
ROLES = ["member"] * 135 + ["lead"] * 10 + ["admin"] * 5


def actor(index):
    # Spread the three roles evenly over the ramp, recycling identities above 150.
    slot = (index * 29) % 150
    return {111: 139, 139: 111}.get(slot, slot)


def journey(index):
    uid = f"u{index}"
    role = ROLES[index]
    team = index % 10
    dashboard = "/dashboard/manager" if role == "admin" else "/dashboard/member"
    yield "GET", "/auth/profile", None
    while True:
        yield "GET", dashboard, None
        yield "GET", "/tasks?limit=12&search=review", None
        yield "GET", "/teams", None
        attendance = yield "GET", "/attendance?month=" + DAY[:7], None
        if role != "member":
            version = attendance.get("days", {}).get(DAY, {}).get("version", 0)
            yield "PUT", "/attendance/" + DAY, dict(version=version, changes={f"u{team}": "Present"})
            yield "POST", "/tasks", dict(title="Review brief", description="Check scope",
                assignedTo=f"u{team}", assignedDate=DAY, dueDate=DUE, projectId=f"p{team}",
                requestId=uuid4().hex)
            requests = yield "GET", "/requests", None
            for item in requests.get("items", []):
                if item.get("review") or (index == 145 and item["status"] == "Pending"):
                    status = "Approved" if int(item["uid"][1:]) % 2 else "Declined"
                    yield "POST", f"/requests/{item['id']}/decision", {"status": status}
                    break
        if role == "admin":
            yield "GET", "/accounting", None
            yield "POST", f"/accounting/inv-{index}/payment", dict(
                amount="10.00", date=DAY, requestId=uuid4().hex)
            yield "GET", "/dashboard/reports?period=monthly", None
            yield "GET", "/members?summary=1", None
            if index == 145:
                yield "GET", "/accounting/reimbursements", None
        else:
            yield "GET", f"/projects/p{team}/documents/d{team}", None
            yield "GET", "/tasks?status=Processing&limit=10", None
            yield "GET", "/requests", None
            yield "GET", "/accounting/mine", None
            yield "POST", f"/tasks/t{index}/updates", dict(
                progress=60, explanation="Reviewed draft", requestId=uuid4().hex)
            yield "GET", dashboard, None
            yield "GET", "/teams", None
            yield "GET", "/auth/profile", None
            yield "GET", "/tasks?limit=10&offset=0", None
            if index % 5 == 0:
                rid = uuid4().hex
                yield "POST", "/accounting/mine", dict(kind="bill", amount="120.00", date=DAY,
                    due=DUE, title="Travel", client="Transit", number=rid, requestId=rid)
            if index % 3 == 0:
                future = (TODAY + timedelta(days=1 + uuid4().int % 365)).isoformat()
                yield "POST", "/requests", dict(kind="Leave", start=future, end=future,
                    reason="Personal day", requestId=uuid4().hex)
        yield "GET", "/operations/support", None

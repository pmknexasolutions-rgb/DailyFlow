"""Idempotent seed script for DailyFlow.

- Preserves existing Firebase Auth UIDs and Firestore task history.
- Sets role='admin' for Manager (pmknexasolutions@gmail.com) and Pravalika
  (23341a4290@gmrit.edu.in), and role='member' for all remaining users.

Usage (from DailyFlow/backend with .env configured):
    python seed_data.py
"""

import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from firebase_admin import auth as fb_auth

from app.config import Config
from app.services.firebase_service import firebase_service, utc_now_iso

DEFAULT_PASSWORD = os.getenv("SEED_DEFAULT_PASSWORD", "DailyFlow@123")

# (Name, Email, Role)
USER_DIRECTORY = [
    ("Manager", "pmknexasolutions@gmail.com", "admin"),
    ("Harshini", "23341a05j9@gmrit.edu.in", "member"),
    ("Sohinie", "23341a05m7@gmrit.edu.in", "member"),
    ("Teja", "23341a1210@gmrit.edu.in", "member"),
    ("Pravalika", "23341a4290@gmrit.edu.in", "admin"),
    ("Durgaprasad", "23341a0146@gmrit.edu.in", "member"),
    ("Hanisha", "23341a0102@gmrit.edu.in", "member"),
    ("Sireesha", "23341a1238@gmrit.edu.in", "member"),
    ("Pavankumar", "23341a4504@gmrit.edu.in", "member"),
    ("Abhishith", "23341a1212@gmrit.edu.in", "member"),
    ("Harikrishna", "23341a1234@gmrit.edu.in", "member"),
    ("Bhavani Sankar", "23341a1211@gmrit.edu.in", "member"),
    ("Lavanya", "24345a1204@gmrit.edu.in", "member"),
    ("Poojitha Ramya", "23341a1222@gmrit.edu.in", "member"),
    ("Akhila", "23341a1204@gmrit.edu.in", "member"),
    ("Anvek", "23341a1205@gmrit.edu.in", "member"),
]


def _find_user_by_email(email: str):
    try:
        return fb_auth.get_user_by_email(email)
    except fb_auth.UserNotFoundError:
        return None


def upsert_user(name: str, email: str, role: str) -> str:
    """Update existing user or create if missing."""
    normalized_email = email.strip().lower()
    user_record = _find_user_by_email(normalized_email)

    if user_record is None:
        user_record = fb_auth.create_user(
            email=normalized_email,
            password=DEFAULT_PASSWORD,
            display_name=name,
        )
        print(f"Created Auth user: {normalized_email} ({user_record.uid})")

    uid = user_record.uid
    doc_ref = firebase_service.db.collection("users").document(uid)
    existing_snap = doc_ref.get()
    existing_data = existing_snap.to_dict() if existing_snap.exists else {}

    # Preserve custom manager display name if already customized in Firestore
    final_name = existing_data.get("name") if (role == "admin" and existing_data.get("name") and existing_data.get("email") == normalized_email) else name
    if final_name != user_record.display_name:
        fb_auth.update_user(uid, display_name=final_name)

    now = utc_now_iso()
    doc_ref.set(
        {
            "uid": uid,
            "name": final_name,
            "email": normalized_email,
            "role": role,
            "createdAt": existing_data.get("createdAt") or now,
            "updatedAt": now,
            "isActive": existing_data.get("isActive", True),
        },
        merge=True,
    )

    # Sync denormalized assignedToName on any existing tasks for this user
    for tdoc in firebase_service.db.collection("tasks").where("assignedTo", "==", uid).stream():
        firebase_service.db.collection("tasks").document(tdoc.id).update(
            {"assignedToName": final_name}
        )

    return uid


def main() -> None:
    firebase_service.initialize(
        credentials_path=Config.FIREBASE_CREDENTIALS_PATH,
        credentials_json=Config.FIREBASE_CREDENTIALS_JSON,
    )

    print("Syncing Admins and Team Members in Firebase Auth & Firestore...")
    synced: list[tuple[str, str, str, str]] = []
    for name, email, role in USER_DIRECTORY:
        uid = upsert_user(name, email, role)
        synced.append((uid, name, email, role))

    # Seed sample tasks only when explicitly requested with --seed-tasks
    seed_tasks = "--seed-tasks" in sys.argv
    existing_tasks = list(firebase_service.db.collection("tasks").limit(1).stream())
    if seed_tasks and not existing_tasks:
        admin_uid = synced[0][0]
        members = [(uid, name) for uid, name, _, role in synced if role == "member"]
        today = datetime.now(timezone.utc).date()
        sample_specs = [
            ("Develop Login Page", "Build responsive login screen with Firebase email/password auth and validation.", "High", "Processing", 60, 1, "Completed the login UI and connected the form validation. Working on API integration."),
            ("Design Database Schema", "Finalize Firestore collections, indexes, and role security rules.", "High", "Completed", 100, -1, "All Firestore rules and composite indexes deployed and verified."),
            ("Implement Task Filters", "Add member, status, and date filtering on the Admin Task page.", "Medium", "Pending", 0, 2, ""),
            ("Build Progress Charts", "Integrate Recharts donut and bar charts for admin monitoring.", "Medium", "Processing", 45, 0, "Chart layout complete; wiring live API metrics."),
            ("API Token Middleware", "Verify Firebase ID tokens on all protected Flask endpoints.", "High", "Completed", 100, -2, "Middleware tested across all endpoints with role checks."),
            ("Write Unit Tests", "Cover task assignment, status updates, and RBAC checks with pytest.", "Medium", "Pending", 0, -1, ""),
        ]

        print("Seeding sample tasks for team members...")
        for idx, (uid, name) in enumerate(members):
            title, desc, priority, status, progress, due_offset, explanation = sample_specs[
                idx % len(sample_specs)
            ]
            task = firebase_service.create_task(
                {
                    "title": f"{title} ({name.split()[0]})",
                    "description": desc,
                    "assignedTo": uid,
                    "assignedDate": str(today - timedelta(days=2)),
                    "dueDate": str(today + timedelta(days=due_offset)),
                    "priority": priority,
                    "instructions": "Submit a concise work explanation at the end of the day.",
                },
                manager_uid=admin_uid,
            )
            if status != "Pending":
                firebase_service.add_task_update(
                    task_id=task["taskId"],
                    member_uid=uid,
                    member_name=name,
                    status=status,
                    progress=progress,
                    explanation=explanation,
                    blockers="" if status == "Completed" else "Waiting for final QA sign-off.",
                )

    print("Sync complete!")
    print("Admins: pmknexasolutions@gmail.com, 23341a4290@gmrit.edu.in (Pravalika)")
    print(f"Default password for newly created accounts: {DEFAULT_PASSWORD}")


if __name__ == "__main__":
    main()

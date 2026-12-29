from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from typing import Any

import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials, firestore

VALID_STATUSES = {"Pending", "Processing", "Completed"}
VALID_PRIORITIES = {"Low", "Medium", "High"}
ADMIN_ROLES = {"admin", "manager"}
VALID_ROLES = {"admin", "member"}


def is_admin_role(role: str | None) -> bool:
    """Return True if the user role grants administrator/manager permissions."""
    return (role or "").lower() in ADMIN_ROLES


def utc_now_iso() -> str:
    """Return the current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


def parse_date_prefix(date_str: str | None) -> str | None:
    """Normalize an ISO date/datetime string to YYYY-MM-DD for comparisons."""
    if not date_str or not isinstance(date_str, str):
        return None
    return date_str.strip()[:10]


def is_task_overdue(task: dict[str, Any], today_str: str | None = None) -> bool:
    """Return True if a non-completed task's dueDate is strictly before today."""
    if task.get("status") == "Completed":
        return False
    due_prefix = parse_date_prefix(task.get("dueDate"))
    if not due_prefix:
        return False
    current_day = today_str or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return due_prefix < current_day


class FirebaseService:
    """Wrapper around Firebase Admin Auth and Cloud Firestore."""

    def __init__(self, db_client: Any = None, auth_client: Any = None) -> None:
        self._db = db_client
        self._auth = auth_client

    def initialize(self, credentials_path: str = "", credentials_json: str = "") -> None:
        """Initialize the Firebase Admin SDK if not already initialized."""
        if not firebase_admin._apps:
            cred = None
            if credentials_json:
                info = json.loads(credentials_json)
                cred = credentials.Certificate(info)
            elif credentials_path and os.path.exists(credentials_path):
                cred = credentials.Certificate(credentials_path)
            elif os.getenv("GOOGLE_APPLICATION_CREDENTIALS"):
                cred = credentials.ApplicationDefault()

            if cred is not None:
                firebase_admin.initialize_app(cred)
            else:
                # Falls back to ADC / project environment if configured on Cloud Run / GCP
                firebase_admin.initialize_app()

        if self._db is None:
            self._db = firestore.client()
        if self._auth is None:
            self._auth = firebase_auth

    @property
    def db(self) -> Any:
        if self._db is None:
            raise RuntimeError(
                "Firestore client is not initialized. Check Firebase credentials in .env."
            )
        return self._db

    @property
    def auth(self) -> Any:
        if self._auth is None:
            raise RuntimeError(
                "Firebase Auth client is not initialized. Check Firebase credentials in .env."
            )
        return self._auth

    def verify_id_token(self, id_token: str) -> dict[str, Any]:
        """Verify a Firebase ID token and return its decoded claims."""
        return self.auth.verify_id_token(id_token, check_revoked=True)

    # ------------------------------------------------------------------
    # Users
    # ------------------------------------------------------------------
    def get_user(self, uid: str) -> dict[str, Any] | None:
        doc = self.db.collection("users").document(uid).get()
        if not doc.exists:
            return None
        data = doc.to_dict() or {}
        data["uid"] = doc.id
        return data

    def create_member_user(
        self, uid: str, name: str, email: str, is_active: bool = True
    ) -> dict[str, Any]:
        """Create a user document strictly with the 'member' role."""
        existing = self.get_user(uid)
        if existing:
            return existing

        now = utc_now_iso()
        user_data = {
            "uid": uid,
            "name": name.strip(),
            "email": email.strip().lower(),
            "role": "member",
            "createdAt": now,
            "isActive": is_active,
        }
        self.db.collection("users").document(uid).set(user_data)
        return user_data

    def list_members(self, include_admins: bool = False) -> list[dict[str, Any]]:
        """Return users sorted by name. By default returns members; optionally includes admins."""
        if include_admins:
            docs = self.db.collection("users").stream()
        else:
            docs = self.db.collection("users").where("role", "==", "member").stream()
        members = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["uid"] = doc.id
            if not data.get("removedAt"):
                members.append(data)
        members.sort(key=lambda u: (0 if is_admin_role(u.get("role")) else 1, (u.get("name") or "").lower()))
        return members

    def create_user_by_admin(
        self,
        name: str,
        email: str,
        password: str,
        role: str = "member",
        is_active: bool = True,
    ) -> dict[str, Any]:
        """Create a new user in Firebase Auth and Firestore."""
        normalized_email = email.strip().lower()
        clean_name = name.strip()
        normalized_role = role.strip().lower()
        if normalized_role not in VALID_ROLES:
            raise ValueError("Role must be 'member' or 'admin'")

        user_record = self.auth.create_user(
            email=normalized_email,
            password=password,
            display_name=clean_name,
            disabled=not is_active,
        )
        now = utc_now_iso()
        user_data = {
            "uid": user_record.uid,
            "name": clean_name,
            "email": normalized_email,
            "role": normalized_role,
            "createdAt": now,
            "updatedAt": now,
            "isActive": bool(is_active),
        }
        self.db.collection("users").document(user_record.uid).set(user_data)
        return user_data

    def update_user_by_admin(self, uid: str, updates: dict[str, Any]) -> dict[str, Any] | None:
        """Consistently update a user in Firebase Auth and Firestore without duplicating accounts."""
        existing = self.get_user(uid)
        if not existing:
            return None

        auth_kwargs: dict[str, Any] = {}
        fs_patch: dict[str, Any] = {"updatedAt": utc_now_iso()}

        if "name" in updates and updates["name"] is not None:
            clean_name = str(updates["name"]).strip()
            if clean_name:
                auth_kwargs["display_name"] = clean_name
                fs_patch["name"] = clean_name

        if "email" in updates and updates["email"] is not None:
            clean_email = str(updates["email"]).strip().lower()
            if clean_email:
                auth_kwargs["email"] = clean_email
                fs_patch["email"] = clean_email

        if "role" in updates and updates["role"] is not None:
            clean_role = str(updates["role"]).strip().lower()
            if clean_role not in VALID_ROLES:
                raise ValueError("Role must be 'member' or 'admin'")
            fs_patch["role"] = clean_role

        if "isActive" in updates and updates["isActive"] is not None:
            active_flag = bool(updates["isActive"])
            auth_kwargs["disabled"] = not active_flag
            fs_patch["isActive"] = active_flag

        if "password" in updates and updates["password"]:
            auth_kwargs["password"] = str(updates["password"])

        if auth_kwargs:
            self.auth.update_user(uid, **auth_kwargs)

        self.db.collection("users").document(uid).update(fs_patch)

        # Keep denormalized assignedToName on tasks in sync if name changed
        if "name" in fs_patch and fs_patch["name"] != existing.get("name"):
            task_docs = self.db.collection("tasks").where("assignedTo", "==", uid).stream()
            for tdoc in task_docs:
                self.db.collection("tasks").document(tdoc.id).update(
                    {"assignedToName": fs_patch["name"]}
                )

        return self.get_user(uid)

    # ------------------------------------------------------------------
    # Tasks
    # ------------------------------------------------------------------
    def create_task(self, payload: dict[str, Any], manager_uid: str, batch=None) -> dict[str, Any]:
        task_id = uuid.uuid4().hex
        now = utc_now_iso()
        assignee = self.get_user(payload["assignedTo"])
        assignee_name = assignee.get("name", "") if assignee else payload.get("assignedToName", "")

        task_doc = {
            "taskId": task_id,
            "title": payload["title"].strip(),
            "description": payload["description"].strip(),
            "teamId": payload.get("teamId", ""),
            "projectId": payload.get("projectId", ""),
            "assignedTo": payload["assignedTo"],
            "assignedToName": assignee_name,
            "assignedBy": manager_uid,
            "assignedDate": payload.get("assignedDate") or now[:10],
            "dueDate": payload["dueDate"],
            "priority": payload.get("priority", "Medium"),
            "instructions": (payload.get("instructions") or "").strip(),
            "status": "Pending",
            "progress": 0,
            "createdAt": now,
            "updatedAt": now,
        }
        ref = self.db.collection("tasks").document(task_id)
        if batch is None:
            ref.set(task_doc)
        else:
            batch.set(ref, task_doc)
        task_doc["isOverdue"] = is_task_overdue(task_doc)
        return task_doc

    def get_task(self, task_id: str) -> dict[str, Any] | None:
        doc = self.db.collection("tasks").document(task_id).get()
        if not doc.exists:
            return None
        data = doc.to_dict() or {}
        data["taskId"] = doc.id
        data["isOverdue"] = is_task_overdue(data)
        return data

    def list_tasks(
        self,
        assigned_to: str | None = None,
        status: str | None = None,
        priority: str | None = None,
        date_filter: str | None = None,
        search: str | None = None,
        overdue_only: bool = False,
    ) -> list[dict[str, Any]]:
        query = self.db.collection("tasks")
        if assigned_to:
            query = query.where("assignedTo", "==", assigned_to)

        docs = query.stream()
        tasks: list[dict[str, Any]] = []
        search_lower = search.strip().lower() if search else ""

        for doc in docs:
            data = doc.to_dict() or {}
            data["taskId"] = doc.id
            data["isOverdue"] = is_task_overdue(data)

            if status and data.get("status") != status:
                continue
            if priority and data.get("priority") != priority:
                continue
            if date_filter:
                assigned_prefix = parse_date_prefix(data.get("assignedDate"))
                due_prefix = parse_date_prefix(data.get("dueDate"))
                if assigned_prefix != date_filter and due_prefix != date_filter:
                    continue
            if overdue_only and not data["isOverdue"]:
                continue
            if search_lower:
                haystack = " ".join(
                    [
                        str(data.get("title", "")),
                        str(data.get("description", "")),
                        str(data.get("assignedToName", "")),
                    ]
                ).lower()
                if search_lower not in haystack:
                    continue

            tasks.append(data)

        tasks.sort(key=lambda t: t.get("updatedAt", ""), reverse=True)
        return tasks

    def update_task(self, task_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
        existing = self.get_task(task_id)
        if not existing:
            return None

        allowed_fields = {
            "teamId", "projectId",
            "title",
            "description",
            "assignedTo",
            "assignedDate",
            "dueDate",
            "priority",
            "instructions",
            "status",
            "progress",
        }
        patch: dict[str, Any] = {
            k: v for k, v in updates.items() if k in allowed_fields and v is not None
        }
        if "assignedTo" in patch:
            assignee = self.get_user(patch["assignedTo"])
            if assignee:
                patch["assignedToName"] = assignee.get("name", "")
        if "title" in patch:
            patch["title"] = str(patch["title"]).strip()
        if "description" in patch:
            patch["description"] = str(patch["description"]).strip()
        if "instructions" in patch:
            patch["instructions"] = str(patch["instructions"]).strip()

        patch["updatedAt"] = utc_now_iso()
        self.db.collection("tasks").document(task_id).update(patch)
        return self.get_task(task_id)

    def delete_task(self, task_id: str) -> bool:
        existing = self.get_task(task_id)
        if not existing:
            return False

        # Clean up related task_updates and feedback records
        for col in ("task_updates", "feedback"):
            related = self.db.collection(col).where("taskId", "==", task_id).stream()
            for doc in related:
                self.db.collection(col).document(doc.id).delete()

        self.db.collection("tasks").document(task_id).delete()
        return True

    # ------------------------------------------------------------------
    # Task Updates (Progress History)
    # ------------------------------------------------------------------
    def add_task_update(
        self,
        task_id: str,
        member_uid: str,
        member_name: str,
        status: str,
        progress: int,
        explanation: str,
        blockers: str = "",
    ) -> dict[str, Any]:
        update_id = uuid.uuid4().hex
        now = utc_now_iso()
        update_doc = {
            "updateId": update_id,
            "taskId": task_id,
            "memberId": member_uid,
            "memberName": member_name,
            "status": status,
            "progress": int(progress),
            "explanation": explanation.strip(),
            "blockers": (blockers or "").strip(),
            "submittedAt": now,
        }
        task_ref = self.db.collection("tasks").document(task_id)
        snapshot = task_ref.get()
        if not snapshot.exists or snapshot.to_dict()["assignedTo"] != member_uid:
            from flask import abort
            abort(409)
        batch = self.db.batch()
        batch.set(self.db.collection("task_updates").document(update_id), update_doc)
        batch.update(task_ref, {"status":status,"progress":progress,"updatedAt":now,"lastSubmission":now},
                     option=self.db.write_option(last_update_time=snapshot.update_time))
        batch.commit()
        return update_doc

    def list_task_updates(self, task_id: str) -> list[dict[str, Any]]:
        docs = self.db.collection("task_updates").where("taskId", "==", task_id).stream()
        items = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["updateId"] = doc.id
            items.append(data)
        items.sort(key=lambda u: u.get("submittedAt", ""), reverse=True)
        return items

    def list_recent_updates(
        self, limit: int = 20, member_id: str | None = None
    ) -> list[dict[str, Any]]:
        query = self.db.collection("task_updates")
        if member_id:
            query = query.where("memberId", "==", member_id)
        docs = query.stream()
        items = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["updateId"] = doc.id
            items.append(data)
        items.sort(key=lambda u: u.get("submittedAt", ""), reverse=True)
        return items[:limit]

    def list_all_updates(self) -> list[dict[str, Any]]:
        """Return all task updates sorted newest-first for reporting."""
        docs = self.db.collection("task_updates").stream()
        items = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["updateId"] = doc.id
            items.append(data)
        items.sort(key=lambda u: u.get("submittedAt", ""), reverse=True)
        return items

    # ------------------------------------------------------------------
    # Feedback
    # ------------------------------------------------------------------
    def add_feedback(
        self,
        task_id: str,
        manager_uid: str,
        manager_name: str,
        member_id: str,
        comment: str,
    ) -> dict[str, Any]:
        feedback_id = uuid.uuid4().hex
        now = utc_now_iso()
        doc = {
            "feedbackId": feedback_id,
            "taskId": task_id,
            "managerId": manager_uid,
            "managerName": manager_name,
            "memberId": member_id,
            "comment": comment.strip(),
            "createdAt": now,
        }
        self.db.collection("feedback").document(feedback_id).set(doc)
        return doc

    def list_task_feedback(self, task_id: str) -> list[dict[str, Any]]:
        docs = self.db.collection("feedback").where("taskId", "==", task_id).stream()
        items = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["feedbackId"] = doc.id
            items.append(data)
        items.sort(key=lambda f: f.get("createdAt", ""), reverse=True)
        return items

    def list_member_feedback(self, member_id: str, limit: int = 15) -> list[dict[str, Any]]:
        docs = self.db.collection("feedback").where("memberId", "==", member_id).stream()
        items = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["feedbackId"] = doc.id
            items.append(data)
        items.sort(key=lambda f: f.get("createdAt", ""), reverse=True)
        return items[:limit]


firebase_service = FirebaseService()

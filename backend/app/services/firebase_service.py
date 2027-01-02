from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from typing import Any
from google.api_core.exceptions import AlreadyExists, FailedPrecondition

import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials, firestore

from app.services.cache import (
    clear_all_caches,
    invalidate_task_views,
    invalidate_user_views,
    token_cache,
    user_cache,
)

VALID_STATUSES = {"Pending", "Processing", "Completed"}
VALID_PRIORITIES = {"Low", "Medium", "High"}
ADMIN_ROLES = {"admin", "manager"}
VALID_ROLES = {"admin", "member"}
MAX_BATCH_OPS = 400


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
    """Wrapper around Firebase Admin Auth and Cloud Firestore with safe caching and batching."""

    def __init__(self, db_client: Any = None, auth_client: Any = None) -> None:
        self._db = db_client
        self._auth = auth_client
        self._scope_id: tuple[int, int] | None = None

    def _sync_cache_scope(self) -> None:
        """Clear in-memory caches whenever underlying DB/Auth clients are swapped (e.g., tests)."""
        current = (id(self._db), id(self._auth))
        if self._scope_id is not None and self._scope_id != current:
            clear_all_caches()
        self._scope_id = current

    def _user_cache_key(self, uid: str) -> str:
        return f"user:{id(self._db)}:{uid}"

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
                firebase_admin.initialize_app()

        if self._db is None:
            self._db = firestore.client()
        if self._auth is None:
            self._auth = firebase_auth
        self._sync_cache_scope()

    @property
    def db(self) -> Any:
        if self._db is None:
            raise RuntimeError(
                "Firestore client is not initialized. Check Firebase credentials in .env."
            )
        self._sync_cache_scope()
        return self._db

    @property
    def auth(self) -> Any:
        if self._auth is None:
            raise RuntimeError(
                "Firebase Auth client is not initialized. Check Firebase credentials in .env."
            )
        self._sync_cache_scope()
        return self._auth

    def verify_id_token(self, id_token: str, check_revoked: bool = True) -> dict[str, Any]:
        """A cached JWT cannot establish whether this account is still authorized."""
        decoded = self.auth.verify_id_token(id_token, check_revoked=True)
        uid = decoded.get("uid")
        if not isinstance(uid, str) or not uid or "/" in uid:
            raise ValueError("Invalid user identifier")
        return decoded

    # ------------------------------------------------------------------
    # Users
    # ------------------------------------------------------------------
    def get_user(self, uid: str, *, use_cache: bool = False) -> dict[str, Any] | None:
        self._sync_cache_scope()
        if not isinstance(uid, str) or not uid or "/" in uid:
            return None
        generation = user_cache.generation
        cache_key = self._user_cache_key(uid)
        if use_cache:
            cached = user_cache.get(cache_key)
            if cached is not None:
                return cached or None

        doc = self.db.collection("users").document(uid).get()
        if not doc.exists:
            if use_cache:
                # Short negative cache prevents repeated reads for invalid UIDs
                user_cache.set(cache_key, {}, ttl=10.0, generation=generation)
            return None
        data = doc.to_dict() or {}
        data["uid"] = doc.id
        if use_cache:
            user_cache.set(cache_key, data, generation=generation)
        return data

    def get_users_batch(self, uids: list[str] | set[str], *, use_cache=True) -> dict[str, dict[str, Any]]:
        """Batch-fetch user profiles, serving warm entries from cache first."""
        self._sync_cache_scope()
        generation = user_cache.generation
        unique_ids = dict.fromkeys(uid for uid in uids if isinstance(uid, str) and uid and "/" not in uid)
        result: dict[str, dict[str, Any]] = {}
        missing: list[str] = []

        for uid in unique_ids:
            cached = user_cache.get(self._user_cache_key(uid)) if use_cache else None
            if cached is not None:
                if cached:
                    result[uid] = cached
            else:
                missing.append(uid)

        if not missing:
            return result

        # Fetch missing profiles in batches via Firestore get_all (falls back cleanly if unavailable)
        users_col = self.db.collection("users")
        if hasattr(self.db, "get_all"):
            for start in range(0, len(missing), 100):
                chunk = missing[start : start + 100]
                refs = [users_col.document(uid) for uid in chunk]
                for snap in self.db.get_all(refs):
                    if snap.exists:
                        data = snap.to_dict() or {}
                        data["uid"] = snap.id
                        user_cache.set(self._user_cache_key(snap.id), data, generation=generation)
                        result[snap.id] = data
                    else:
                        user_cache.set(self._user_cache_key(snap.id), {}, ttl=10.0, generation=generation)
        else:
            for uid in missing:
                user = self.get_user(uid, use_cache=use_cache)
                if user:
                    result[uid] = user
        return result

    def create_member_user(
        self, uid: str, name: str, email: str, is_active: bool = True
    ) -> dict[str, Any]:
        """Create a user document strictly with the 'member' role."""
        existing = self.get_user(uid, use_cache=False)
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
        try:
            self.db.collection("users").document(uid).create(user_data)
        except AlreadyExists:
            invalidate_user_views(uid)
            return self.get_user(uid)
        invalidate_user_views(uid)
        return user_data

    def list_members(self, include_admins: bool = False) -> list[dict[str, Any]]:
        """Return users sorted by name. By default returns members; optionally includes admins."""
        generation = user_cache.generation
        if include_admins:
            docs = self.db.collection("users").stream()
        else:
            docs = self.db.collection("users").where("role", "==", "member").stream()
        members = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["uid"] = doc.id
            user_cache.set(self._user_cache_key(doc.id), data, generation=generation)
            if not data.get("removedAt"):
                members.append(data)
        members.sort(
            key=lambda u: (0 if is_admin_role(u.get("role")) else 1, (u.get("name") or "").lower())
        )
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
        invalidate_user_views(user_record.uid)
        return user_data

    def update_user_by_admin(self, uid: str, updates: dict[str, Any]) -> dict[str, Any] | None:
        """Consistently update a user in Firebase Auth and Firestore using batched task updates."""
        ref = self.db.collection("users").document(uid)
        snapshot = ref.get()
        existing = snapshot.to_dict()
        if not existing:
            return None
        if existing.get("removedAt") and updates != {"isActive": False}:
            raise FailedPrecondition("Archived")
        if updates.get("password") and is_admin_role(existing.get("role")):
            raise FailedPrecondition("Protected account")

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

        try:
            ref.update(fs_patch, option=self.db.write_option(last_update_time=snapshot.update_time))
        finally:
            # Auth may already be disabled even if the profile write raced.
            invalidate_user_views(uid)
            if fs_patch.get("isActive") is False:
                token_cache.clear()
                self.auth.revoke_refresh_tokens(uid)

        # Keep denormalized assignedToName on tasks in sync with batched writes (not N+1)
        if "name" in fs_patch and fs_patch["name"] != existing.get("name"):
            task_refs = [
                self.db.collection("tasks").document(tdoc.id)
                for tdoc in self.db.collection("tasks").where("assignedTo", "==", uid).stream()
            ]
            for start in range(0, len(task_refs), MAX_BATCH_OPS):
                batch = self.db.batch()
                for ref in task_refs[start : start + MAX_BATCH_OPS]:
                    batch.update(ref, {"assignedToName": fs_patch["name"]})
                batch.commit()
                invalidate_task_views(uid)

        return self.get_user(uid, use_cache=False)

    # ------------------------------------------------------------------
    # Tasks
    # ------------------------------------------------------------------
    def create_task(
        self,
        payload: dict[str, Any],
        manager_uid: str,
        batch=None,
        assignee_name: str | None = None,
    ) -> dict[str, Any]:
        task_id = uuid.uuid4().hex
        now = utc_now_iso()
        if assignee_name is None:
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
            invalidate_task_views(payload["assignedTo"], team_id=task_doc.get("teamId") or None)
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
        limit: int | None = None,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        query = self.db.collection("tasks")
        if assigned_to:
            query = query.where("assignedTo", "==", assigned_to)
        elif status:
            # Safe single-field equality pushdown (no extra composite index required)
            query = query.where("status", "==", status)
        elif priority:
            query = query.where("priority", "==", priority)

        docs = query.stream()
        tasks: list[dict[str, Any]] = []
        search_lower = search.strip().lower() if search else ""
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")

        for doc in docs:
            data = doc.to_dict() or {}
            data["taskId"] = doc.id
            data["isOverdue"] = is_task_overdue(data, today_str=today_str)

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
        if offset > 0:
            tasks = tasks[offset:]
        if limit is not None and limit >= 0:
            tasks = tasks[:limit]
        return tasks

    def update_task(self, task_id: str, updates: dict[str, Any], *, snapshot=None) -> dict[str, Any] | None:
        ref = self.db.collection("tasks").document(task_id)
        snapshot = snapshot or ref.get()
        existing = snapshot.to_dict()
        if not existing:
            return None

        allowed_fields = {
            "teamId",
            "projectId",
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
        ref.update(patch, option=self.db.write_option(last_update_time=snapshot.update_time))
        invalidate_task_views(
            {u for u in (existing.get("assignedTo"), patch.get("assignedTo")) if u},
            team_id={t for t in (existing.get("teamId"), patch.get("teamId")) if t} or None,
        )
        return self.get_task(task_id)

    def delete_task(self, task_id: str) -> bool:
        existing = self.get_task(task_id)
        if not existing:
            return False

        # Batch-delete related task_updates, feedback, and parent task (eliminates N+1 deletes)
        refs_to_delete = []
        for col in ("task_updates", "feedback"):
            related = self.db.collection(col).where("taskId", "==", task_id).stream()
            for doc in related:
                refs_to_delete.append(self.db.collection(col).document(doc.id))
        refs_to_delete.append(self.db.collection("tasks").document(task_id))

        for start in range(0, len(refs_to_delete), MAX_BATCH_OPS):
            batch = self.db.batch()
            for ref in refs_to_delete[start : start + MAX_BATCH_OPS]:
                batch.delete(ref)
            batch.commit()
            invalidate_task_views(existing.get("assignedTo"), team_id=existing.get("teamId") or None)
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
        batch=None,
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
        if batch is None:
            batch = self.db.batch()
        batch.set(self.db.collection("task_updates").document(update_id), update_doc)
        batch.update(
            task_ref,
            {
                "status": status,
                "progress": int(progress),
                "updatedAt": now,
                "lastSubmission": now,
            },
            option=self.db.write_option(last_update_time=snapshot.update_time),
        )
        batch.commit()
        invalidate_task_views(member_uid, team_id=(snapshot.to_dict() or {}).get("teamId") or None)
        return update_doc

    def list_task_updates(self, task_id: str) -> list[dict[str, Any]]:
        query = self.db.collection("task_updates").where("taskId", "==", task_id)
        docs = self._stream_ordered(query, "submittedAt", descending=True)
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
        """Return newest updates using Firestore order_by+limit when supported (saves reads)."""
        query = self.db.collection("task_updates")
        if member_id:
            query = query.where("memberId", "==", member_id)
        docs = self._stream_ordered(query, "submittedAt", descending=True, limit=limit)
        items = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["updateId"] = doc.id
            items.append(data)
        items.sort(key=lambda u: u.get("submittedAt", ""), reverse=True)
        return items[:limit]

    def list_all_updates(
        self, start_iso: str | None = None, end_iso: str | None = None
    ) -> list[dict[str, Any]]:
        """Return task updates sorted newest-first, optionally bounded to an ISO date range."""
        query = self.db.collection("task_updates")
        if start_iso and end_iso and hasattr(query, "order_by"):
            try:
                bounded = (
                    query.where("submittedAt", ">=", start_iso)
                    .where("submittedAt", "<=", end_iso + "\uf8ff")
                )
                docs = bounded.stream()
            except Exception:
                docs = query.stream()
        else:
            docs = query.stream()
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
        invalidate_task_views(member_id, include_teams=False)
        return doc

    def list_task_feedback(self, task_id: str) -> list[dict[str, Any]]:
        query = self.db.collection("feedback").where("taskId", "==", task_id)
        docs = self._stream_ordered(query, "createdAt", descending=True)
        items = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["feedbackId"] = doc.id
            items.append(data)
        items.sort(key=lambda f: f.get("createdAt", ""), reverse=True)
        return items

    def list_member_feedback(self, member_id: str, limit: int = 15) -> list[dict[str, Any]]:
        query = self.db.collection("feedback").where("memberId", "==", member_id)
        docs = self._stream_ordered(query, "createdAt", descending=True, limit=limit)
        items = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["feedbackId"] = doc.id
            items.append(data)
        items.sort(key=lambda f: f.get("createdAt", ""), reverse=True)
        return items[:limit]

    @staticmethod
    def _stream_ordered(
        query: Any, field: str, descending: bool = True, limit: int | None = None
    ):
        """Push order_by and limit down to Firestore when the client supports them."""
        if hasattr(query, "order_by"):
            try:
                direction = (
                    firestore.Query.DESCENDING if descending else firestore.Query.ASCENDING
                )
                ordered = query.order_by(field, direction=direction)
                if limit is not None and hasattr(ordered, "limit"):
                    ordered = ordered.limit(limit)
                return list(ordered.stream())
            except (FailedPrecondition, AttributeError, NotImplementedError):
                # Fallback if composite index hasn't been deployed yet or using fake DB
                pass
        return query.stream()


firebase_service = FirebaseService()

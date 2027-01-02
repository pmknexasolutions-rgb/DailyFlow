import io, os, zipfile
from app.routes import workspace
from uuid import uuid4
from flask import request, g, send_file, abort
from firebase_admin import storage
from google.api_core.exceptions import GoogleAPIError, NotFound, FailedPrecondition
from app.routes.teams import teams, queue_trash, admin, roster, ref, fs, utc_now_iso
from app.middleware.auth_middleware import require_auth
from app.services.cache import invalidate_team_views
from werkzeug.utils import secure_filename

LIMIT = 5 * 1024 * 1024
CHUNK = 768 * 1024


def valid_file(ext, data):
    if not data or len(data) > LIMIT:
        return False
    if ext in ("doc", "xls", "ppt"):
        return data.startswith(bytes.fromhex("d0cf11e0a1b11ae1"))
    if ext in ("pdf", "jpg", "png"):
        return data.startswith(
            {"pdf": b"%PDF-", "jpg": b"\xff\xd8\xff", "png": b"\x89PNG\r\n\x1a\n"}[ext]
        )
    if ext not in ("docx", "xlsx", "pptx", "zip"):
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            return ext == "zip" or (
                "[Content_Types].xml" in z.namelist()
                and {
                    "docx": "word/document.xml",
                    "xlsx": "xl/workbook.xml",
                    "pptx": "ppt/presentation.xml",
                }[ext]
                in z.namelist()
            )
    except (ValueError, zipfile.BadZipFile):
        return False


def bucket():
    return storage.bucket(
        os.getenv("FIREBASE_STORAGE_BUCKET", "dailyflow-2f934.firebasestorage.app")
    )


@teams.post("/projects/<pid>/documents")
@teams.route("/projects/<pid>/documents/<did>", methods=["GET", "PUT", "DELETE"])
@require_auth
def documents(pid, did=None):
    p = ref("projects", pid).get().to_dict()
    if not p:
        abort(404)
    uid = g.current_user["uid"]
    if not admin() and (
        request.method not in ("GET", "HEAD")
        or not any(
            t["id"] == p["teamId"] and uid in t["memberIds"] for t in roster()["teams"]
        )
    ):
        abort(403)
    doc = ref("project_documents", did or uuid4().hex)
    snap = doc.get() if did else None
    old = snap.to_dict() if snap else None
    if did and (not old or old["projectId"] != pid):
        abort(404)
    try:
        if request.method in ("GET", "HEAD"):
            if old.get("driveId"):
                data = workspace.download(old)
            elif "chunks" in old:
                parts = fs.db.get_all([ref("project_file_parts", k) for k in old["chunks"]])
                content = {part.id: part.to_dict()["data"] for part in parts if part.exists}
                if len(content) != len(old["chunks"]):
                    return {"error": "File changed. Refresh and try again."}, 409
                data = b"".join(content[k] for k in old["chunks"])
            else:
                data = bucket().blob(old["path"]).download_as_bytes(timeout=20)
            inline = request.args.get("view") == "1" and old["ext"] in (
                "jpg",
                "png",
                "pdf",
            )
            resp = send_file(
                io.BytesIO(data),
                download_name=old["name"],
                as_attachment=not inline,
                mimetype=None if inline else "application/octet-stream",
            )
            resp.headers.update(
                {
                    "Cache-Control": "private, no-store",
                    "X-Content-Type-Options": "nosniff",
                    "Content-Security-Policy": "sandbox",
                }
            )
            return resp
        if request.method == "DELETE":
            if "path" in old:
                try:
                    bucket().blob(old["path"]).delete(timeout=15)
                except NotFound:
                    pass
            batch = fs.db.batch()
            queue_trash(batch, old)
            for k in old.get("chunks", []):
                batch.delete(ref("project_file_parts", k))
            batch.delete(doc, option=fs.db.write_option(last_update_time=snap.update_time))
            batch.commit()
            invalidate_team_views()
            return {"deleted": True}
        f = request.files.get("file")
        name = secure_filename(f.filename or "") if f else ""
        ext = name.rsplit(".", 1)[-1].lower()
        data = f.read(LIMIT + 1) if f else b""
        if "." not in name or len(name) > 180 or not valid_file(ext, data):
            return {"error": "Unsupported or invalid document. Maximum 5 MiB."}, 400
        # Metadata and all file parts change in one commit. File bytes are
        # never included in dashboard polling or written to Render's filesystem.
        batch = fs.db.batch()
        metadata = dict(projectId=pid, name=name, ext=ext, size=len(data),
                        uploadedBy=uid, uploadedAt=utc_now_iso(), chunks=[])
        if workspace.settings().get("url") or (old and old.get("driveId")):
            metadata.update(workspace.upload(name, data))
        else:
            for start in range(0, len(data), CHUNK):
                key = uuid4().hex
                metadata["chunks"].append(key)
                batch.set(ref("project_file_parts", key), {"data": data[start:start + CHUNK]})
        if old:
            queue_trash(batch, old)
            for key in old.get("chunks", []):
                batch.delete(ref("project_file_parts", key))
            if "path" in old:
                from google.cloud.firestore import DELETE_FIELD
                metadata["path"] = DELETE_FIELD
            batch.update(doc, metadata, option=fs.db.write_option(last_update_time=snap.update_time))
        else:
            batch.set(doc, metadata)
        batch.commit()
        invalidate_team_views()
        if old and "path" in old:
            try:
                bucket().blob(old["path"]).delete(timeout=15)
            except NotFound:
                pass
            except GoogleAPIError:
                return {"error":"Replacement saved. Remove the previous object from Cloud Storage manually."}, 503
        return {"id": doc.id, "name": name}, 201
    except FailedPrecondition:
        raise
    except (GoogleAPIError, ValueError):
        return {"error":"File storage unavailable. Check Firebase permissions and quota."}, 503

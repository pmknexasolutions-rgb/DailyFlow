import io, os, zipfile
from uuid import uuid4
from flask import request, g, send_file, abort
from firebase_admin import storage
from google.api_core.exceptions import GoogleAPIError, NotFound
from app.routes.teams import teams, admin, roster, ref, fs, utc_now_iso
from app.middleware.auth_middleware import require_auth
from werkzeug.utils import secure_filename

LIMIT = 10 * 1024 * 1024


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
        request.method != "GET"
        or uid not in p["memberIds"]
        or not any(
            t["id"] == p["teamId"] and uid in t["memberIds"] for t in roster()["teams"]
        )
    ):
        abort(403)
    doc = ref("project_documents", did or uuid4().hex)
    old = doc.get().to_dict() if did else None
    if did and (not old or old["projectId"] != pid):
        abort(404)
    try:
        if request.method == "GET":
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
            try:
                bucket().blob(old["path"]).delete(timeout=15)
            except NotFound:
                pass
            doc.delete()
            return {"deleted": True}
        f = request.files.get("file")
        name = secure_filename(f.filename or "") if f else ""
        ext = name.rsplit(".", 1)[-1].lower()
        data = f.read(LIMIT + 1) if f else b""
        if "." not in name or not valid_file(ext, data):
            return {"error": "Unsupported or invalid document. Maximum 10 MB."}, 400
        path = f"dailyflow/projects/{pid}/{uuid4().hex}"
        blob = bucket().blob(path)
        blob.upload_from_string(
            data, content_type="application/octet-stream", timeout=20
        )
        try:
            doc.set(
                dict(
                    projectId=pid,
                    path=path,
                    name=name,
                    ext=ext,
                    size=len(data),
                    uploadedBy=uid,
                    uploadedAt=utc_now_iso(),
                )
            )
        except Exception:
            blob.delete()
            raise
        if old:
            try:
                bucket().blob(old["path"]).delete()
            except NotFound:
                pass
        return {"id": doc.id, "name": name}, 201
    except (GoogleAPIError, ValueError):
        return {
            "error": "Storage unavailable. Check bucket setup and service account access."
        }, 503

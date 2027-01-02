import json
import logging
import os
import time
import uuid

from flask import Flask, g, jsonify, request
from flask_cors import CORS

from app.config import Config
from app.middleware.rate_limit import client_ip, rate_limiter
from app.routes.accounting import accounting
from app.routes.attendance import attendance
from app.routes.auth import auth_bp
from app.routes.company import company
from app.routes.dashboard import dashboard_bp
from app.routes.members import members_bp
from app.routes.operations import operations
from app.routes import passwords  # noqa: F401 - registers route on auth_bp
from app.routes.tasks import tasks_bp
from app.routes import workspace  # noqa: F401 - registers routes on company
from app.services.cache import cache_metrics
from app.services.firebase_service import firebase_service

_STARTED_AT = time.time()


def _configure_logging(app: Flask) -> None:
    if not app.logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(message)s"))
        app.logger.addHandler(handler)
    app.logger.setLevel(logging.INFO if not app.debug else logging.DEBUG)
    app.logger.propagate = False


def create_app(init_firebase: bool = True, test_config: dict | None = None) -> Flask:
    """Create and configure the DailyFlow Flask application."""
    app = Flask(__name__)
    app.config.from_object(Config)
    app.config["TRUSTED_PROXY_HOPS"] = int(os.getenv("TRUSTED_PROXY_HOPS", "0"))
    if test_config:
        app.config.update(test_config)

    _configure_logging(app)

    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": app.config["CORS_ORIGINS"],
                "methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                "allow_headers": [
                    "Authorization",
                    "Content-Type",
                    "X-Confirm-Delete",
                    "X-DailyFlow-Manual",
                    "X-Request-Id",
                ],
                "expose_headers": ["X-Request-Id", "Server-Timing", "Retry-After"],
                "max_age": 3600,
            }
        },
        supports_credentials=True,
    )

    if init_firebase:
        firebase_service.initialize(
            credentials_path=app.config.get("FIREBASE_CREDENTIALS_PATH", ""),
            credentials_json=app.config.get("FIREBASE_CREDENTIALS_JSON", ""),
        )

    from app.routes.documents import teams

    app.config["MAX_CONTENT_LENGTH"] = 6 * 1024 * 1024
    app.register_blueprint(company, url_prefix="/api")
    app.register_blueprint(teams, url_prefix="/api")
    app.register_blueprint(attendance, url_prefix="/api/attendance")
    app.register_blueprint(accounting, url_prefix="/api/accounting")
    app.register_blueprint(operations, url_prefix="/api/operations")
    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(tasks_bp, url_prefix="/api/tasks")
    app.register_blueprint(members_bp, url_prefix="/api/members")
    app.register_blueprint(dashboard_bp, url_prefix="/api/dashboard")

    @app.before_request
    def _begin_request():
        g.req_start = time.perf_counter()
        raw_req_id = request.headers.get("X-Request-Id", "")
        g.request_id = (
            raw_req_id[:36] if raw_req_id and raw_req_id.replace("-", "").isalnum() else uuid.uuid4().hex[:16]
        )
        # Skip rate limiting for health probes and CORS preflights
        if request.method == "OPTIONS" or request.path in ("/api/health", "/api/ready"):
            return None
        # Disable global IP limiter only in explicit testing mode when tests hammer routes
        if app.config.get("TESTING"):
            return None
        read = request.method in ("GET", "HEAD")
        limit = 360 if read else 120
        allowed, retry_after = rate_limiter.allow(
            f"global:{'read' if read else 'write'}:{client_ip()}", limit=limit, window_seconds=60
        )
        if not allowed:
            resp = jsonify({"error": "Too many requests. Please wait a moment and retry."})
            resp.status_code = 429
            resp.headers["Retry-After"] = str(retry_after)
            return resp
        return None

    @app.after_request
    def _finalize_request(response):
        elapsed_ms = round((time.perf_counter() - getattr(g, "req_start", time.perf_counter())) * 1000, 2)
        req_id = getattr(g, "request_id", "")
        if req_id:
            response.headers["X-Request-Id"] = req_id
        response.headers["Server-Timing"] = f"app;dur={elapsed_ms}"
        response.headers.setdefault("Cache-Control", "private, no-store")
        # Security headers on all API responses
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

        # Structured JSON log without sensitive fields (no tokens, emails, passwords, or payloads)
        if request.method != "OPTIONS" and not app.config.get("TESTING"):
            log_entry = {
                "event": "http_request",
                "requestId": req_id,
                "method": request.method,
                "path": str(request.url_rule or "unmatched"),
                "status": response.status_code,
                "durationMs": elapsed_ms,
                "role": getattr(g, "auth_role", None),
            }
            if elapsed_ms >= 500 or response.status_code >= 500:
                app.logger.warning(json.dumps(log_entry))
            else:
                app.logger.info(json.dumps(log_entry))
        return response

    @app.route("/api/health", methods=["GET"])
    def health_check():
        """Lightweight liveness probe (zero Firestore reads)."""
        return jsonify({"status": "ok", "service": "DailyFlow API"}), 200

    @app.route("/api/ready", methods=["GET"])
    def readiness_check():
        """Readiness probe reporting initialization state, uptime, and cache health."""
        initialized = firebase_service._db is not None and firebase_service._auth is not None
        status_code = 200 if initialized else 503
        payload = {
            "status": "ready" if initialized else "initializing",
            "service": "DailyFlow API",
            "uptimeSeconds": int(time.time() - _STARTED_AT),
            "workerConfig": {
                "workers": os.getenv("WEB_CONCURRENCY", "1"),
                "threads": os.getenv("GUNICORN_THREADS", "8"),
            },
            "caches": cache_metrics(),
        }
        return jsonify(payload), status_code

    from google.api_core.exceptions import (
        AlreadyExists,
        DeadlineExceeded,
        FailedPrecondition,
        ResourceExhausted,
        ServiceUnavailable,
    )
    from werkzeug.exceptions import HTTPException

    @app.errorhandler(AlreadyExists)
    @app.errorhandler(FailedPrecondition)
    def concurrent_change(error):
        return jsonify(error="Record changed. Refresh before retrying."), 409

    @app.errorhandler(ResourceExhausted)
    def quota_exhausted(error):
        app.logger.warning(json.dumps({"event": "firestore_quota_exhausted", "path": str(request.url_rule or "unmatched")}))
        return jsonify(error="Daily database quota reached. Please try again later."), 429

    @app.errorhandler(ServiceUnavailable)
    @app.errorhandler(DeadlineExceeded)
    def upstream_unavailable(error):
        app.logger.warning(json.dumps({"event": "upstream_unavailable", "path": str(request.url_rule or "unmatched")}))
        return jsonify(error="Database service is temporarily unavailable. Please retry."), 503

    @app.errorhandler(413)
    def too_large(error):
        return jsonify(error="Maximum file size is 5 MiB."), 413

    @app.errorhandler(Exception)
    def unexpected_error(error):
        if isinstance(error, HTTPException) and error.code and error.code < 500:
            return jsonify(error=error.description), error.code
        app.logger.error(
            json.dumps(
                {
                    "event": "unhandled_exception",
                    "requestId": getattr(g, "request_id", ""),
                    "path": str(request.url_rule or "unmatched"),
                    "errorType": type(error).__name__,
                }
            )
        )
        status = error.code if isinstance(error, HTTPException) else 500
        return jsonify(error="An unexpected server error occurred. Please try again."), status or 500

    return app

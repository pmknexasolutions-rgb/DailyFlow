from flask import Flask, jsonify
from flask_cors import CORS

from app.config import Config
from app.routes.attendance import attendance
from app.routes.accounting import accounting
from app.routes.operations import operations
from app.routes.company import company
from app.routes import workspace
from app.routes.auth import auth_bp
from app.routes import passwords
from app.routes.dashboard import dashboard_bp
from app.routes.members import members_bp
from app.routes.tasks import tasks_bp
from app.services.firebase_service import firebase_service


def create_app(init_firebase: bool = True, test_config: dict | None = None) -> Flask:
    """Create and configure the DailyFlow Flask application."""
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    CORS(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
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

    @app.route("/api/health", methods=["GET"])
    def health_check():
        return jsonify({"status": "ok", "service": "DailyFlow API"}), 200

    from google.api_core.exceptions import FailedPrecondition

    @app.errorhandler(FailedPrecondition)
    def concurrent_change(error):
        return jsonify(error="Record changed. Refresh before retrying."), 409

    @app.errorhandler(413)
    def too_large(error):
        return jsonify(error="Maximum file size is 5 MiB."), 413

    return app

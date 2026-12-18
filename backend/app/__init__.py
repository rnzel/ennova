# ENNOVA (Alaala) – Team members: [Full name] – Front End; [Full name] – Back End; [Full name] – Q/A; [Full name] – UI/UX Designer; [Full name] – Documentator
# Paradigm: Infrastructure / Flask application factory
from __future__ import annotations

import logging
import shutil
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from flask import Flask, jsonify
from flask_limiter.errors import RateLimitExceeded

from app.ai.model_summaries import ModelSummarizer
from app.ai.provider import create_model_client
from app.ai.summaries import FakeSummarizer, InMemorySummaryStore
from app.domain.accounts import InMemoryUserRepository
from app.infrastructure.sql_user_repository import SQLAlchemyUserRepository
from app.domain.diary import InMemoryEntryRepository
from app.errors import (
    EnnovaError,
    GENERIC_ERROR_CODE,
    GENERIC_PUBLIC_MESSAGE,
    PolicySyntaxError,
    to_public_response,
)
from app.policy import PrologAccessBridge
from app.services.access_facts import build_app_facts
from app.services.api_state import AuditRecord, InMemoryApiState
from app.services.auth_service import AuthService
from app.services.diary_service import DiaryService
from app.services.grounded_qa import GroundedQAService
from app.services.released_letters import ReleasedLetterService
from app.infrastructure.sql_dead_man_switch import DeadManSwitchService
from app.services.owner_grounded_qa import OwnerGroundedQAService
from app.infrastructure.sql_persistence import (
    SQLAlchemyApiState, SQLAlchemyEntryRepository, SQLAlchemyOwnerConversationStore,
    SQLAlchemySummaryStore, SQLAlchemyDerivedVersionRepository, SQLAlchemyPendingReviewRepository,
    SQLAlchemyReleasedLetterReadRepository,
)
from app.services.writing_service import WritingService
from app.routes import (
    ask_bp,
    auth_bp,
    death_bp,
    dead_man_switch_bp,
    entries_bp,
    inbox_bp,
    owner_ask_bp,
    policy_bp,
    notifications_bp,
)
from app.routes.common import limiter
from .config import BaseConfig, get_database_connect_args
from .extensions import db, migrate


def create_app(
    *,
    clock=None,
    model_client=None,
    summarizer=None,
    config_overrides: dict | None = None,
    user_repository=None,
    entry_repository=None,
    api_state=None,
    summary_store=None,
) -> Flask:
    """Create and configure the Flask application instance."""
    app = Flask(__name__)
    app.config.from_object(BaseConfig)
    if config_overrides:
        app.config.update(config_overrides)
    app_clock = clock or (lambda: datetime.now(timezone.utc))
    if app.config.get("TESTING") and not app.config.get("SQLALCHEMY_DATABASE_URI"):
        app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite://"
    app.config["MAX_CONTENT_LENGTH"] = BaseConfig.MAX_CONTENT_LENGTH
    # Flask-Limiter supplies Retry-After and rate-limit reset metadata on 429s.
    app.config.setdefault("RATELIMIT_HEADERS_ENABLED", True)

    database_uri = app.config.get("SQLALCHEMY_DATABASE_URI")
    if not config_overrides and not database_uri:
        raise RuntimeError("MySQL DATABASE_URL is required for account storage.")
    if user_repository is None and app.config.get("TESTING"):
        user_repository = InMemoryUserRepository()
    elif user_repository is None:
        if not isinstance(database_uri, str) or not database_uri.startswith("mysql+"):
            raise RuntimeError("MySQL DATABASE_URL is required for account storage.")
        user_repository = SQLAlchemyUserRepository(clock=app_clock)
    if isinstance(user_repository, SQLAlchemyUserRepository):
        user_repository.bind_clock(app_clock)

    if isinstance(app.config.get("SQLALCHEMY_DATABASE_URI"), str) and app.config["SQLALCHEMY_DATABASE_URI"].startswith("mysql"):
        app.config["SQLALCHEMY_ENGINE_OPTIONS"] = {
            "connect_args": get_database_connect_args(app.config.get("AIVEN_CA_PATH")),
            "pool_pre_ping": True,
            "pool_recycle": 280,
        }

    db.init_app(app)
    if app.config.get("TESTING") and str(app.config.get("SQLALCHEMY_DATABASE_URI", "")).startswith("sqlite"):
        from sqlalchemy import event
        with app.app_context():
            sqlite_engine = db.engine
        @event.listens_for(sqlite_engine, "connect")
        def _enable_sqlite_foreign_keys(connection, _record):
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    migrate.init_app(app, db)
    limiter.init_app(app)

    durable = not app.config.get("TESTING")
    entry_repository = entry_repository or (SQLAlchemyEntryRepository() if durable else InMemoryEntryRepository())
    api_state = api_state or (SQLAlchemyApiState() if durable else InMemoryApiState())
    auth_service = AuthService(
        user_repository,
        clock=app_clock,
        jwt_secret=app.config.get("JWT_SECRET_KEY"),
    )
    persist_dead_switch_reports = (
        not app.config.get("TESTING")
        or str(app.config.get("SQLALCHEMY_DATABASE_URI", "")).startswith("sqlite:")
    )
    dead_man_switch_service = DeadManSwitchService(
        app_clock, persist_reports=persist_dead_switch_reports
    )
    diary_service = DiaryService(entry_repository)
    derived_repository = SQLAlchemyDerivedVersionRepository()
    pending_review_repository = SQLAlchemyPendingReviewRepository()
    summary_store = summary_store or (SQLAlchemySummaryStore() if durable else InMemorySummaryStore())
    if model_client is None:
        try:
            model_client = create_model_client()
        except EnnovaError:
            model_client = None
    writing_service = WritingService(diary_service, model_client, derived_repository,
                                     app_clock, pending_review_repository)
    app_summarizer = summarizer or (
        ModelSummarizer(model_client) if model_client is not None else FakeSummarizer()
    )
    swipl = shutil.which(app.config["SWIPL_EXECUTABLE"])
    if swipl is None:
        swipl = app.config["SWIPL_EXECUTABLE"]
    bridge = PrologAccessBridge(swipl)
    try:
        app_timezone = ZoneInfo(app.config["APP_TIMEZONE"])
    except Exception:
        app_timezone = timezone.utc

    def today():
        return app_clock().astimezone(app_timezone).date()

    def facts(owner_id):
        auth_repository = auth_service._repository
        person_ids = {
            account.account_id: account.person_id
            for account in auth_repository.list_for_owner(owner_id)
        }
        person_ids.update({
            relationship.account_id: relationship.person_id
            for relationship in auth_repository.list_relationships_for_owner(owner_id)
        })
        return build_app_facts(
            owner_id,
            diary_service.list_entries(owner_id),
            auth_service.registered_person_ids(owner_id),
            account_person_ids=tuple(person_ids.items()),
            beneficiary_scopes=tuple(
                (relationship.person_id, relationship.access_scope.value)
                for relationship in auth_repository.list_relationships_for_owner(owner_id)
            ),
            death_triggered=api_state.is_triggered(owner_id),
            policy_frozen=api_state.is_triggered(owner_id),
        )

    released_letter_service = ReleasedLetterService(
        diary_service,
        auth_service,
        api_state,
        facts,
        bridge,
        SQLAlchemyReleasedLetterReadRepository(),
        today,
        app_clock,
    )

    app.extensions.update(
        {
            "auth_service": auth_service,
            "diary_service": diary_service,
            "writing_service": writing_service,
            "derived_version_repository": derived_repository,
            "pending_review_repository": pending_review_repository,
            "api_state": api_state,
            "dead_man_switch_service": dead_man_switch_service,
            "released_letter_service": released_letter_service,
            "audit_record": AuditRecord,
            "clock": app_clock,
            "today": today,
            "model_client": model_client,
            "summarizer": app_summarizer,
            "summary_store": summary_store,
            "facts_builder": facts,
            "limiter": limiter,
        }
    )
    if model_client is not None:
        app.extensions["qa_service"] = GroundedQAService(
            diary_service,
            bridge,
            model_client,
            summary_store,
        )
        app.extensions["owner_qa_service"] = OwnerGroundedQAService(
            diary_service,
            model_client,
            SQLAlchemyOwnerConversationStore() if durable else None,
        )

    @app.errorhandler(400)
    def bad_request(error):
        return jsonify(
            {"code": "invalid_request", "message": GENERIC_PUBLIC_MESSAGE}
        ), 400

    @app.errorhandler(Exception)
    def handle_error(error):
        if isinstance(error, PolicySyntaxError):
            response = to_public_response(error)
            response.update({"line": error.line, "column": error.column})
            return jsonify(response), 400
        if isinstance(error, EnnovaError):
            response = to_public_response(error)
            status = (
                401 if error.code == "authentication_error"
                else 409 if error.code == "conflict"
                else 503 if error.code == "ai_service_unavailable"
                else 400
            )
            return jsonify(response), status
        if isinstance(error, PermissionError):
            return jsonify(
                {"code": "operation_unavailable", "message": GENERIC_PUBLIC_MESSAGE}
            ), 403
        if isinstance(error, ValueError):
            return jsonify(
                {"code": "invalid_request", "message": GENERIC_PUBLIC_MESSAGE}
            ), 400
        logging.getLogger(__name__).error(
            "Unhandled API error: %s", type(error).__name__
        )
        return jsonify(
            {"code": GENERIC_ERROR_CODE, "message": GENERIC_PUBLIC_MESSAGE}
        ), 500

    @app.errorhandler(404)
    def not_found(error):
        return jsonify(
            {"code": "not_found", "message": GENERIC_PUBLIC_MESSAGE}
        ), 404

    @app.after_request
    def security_headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers.pop("Server", None)
        return response

    @app.errorhandler(413)
    def too_large(error):
        return jsonify(
            {"code": "request_too_large", "message": GENERIC_PUBLIC_MESSAGE}
        ), 413

    @app.errorhandler(RateLimitExceeded)
    def rate_limited(error):
        return jsonify(
            {"code": "rate_limited", "message": GENERIC_PUBLIC_MESSAGE}
        ), 429

    app.register_blueprint(auth_bp)
    app.register_blueprint(entries_bp)
    app.register_blueprint(inbox_bp)
    app.register_blueprint(policy_bp)
    app.register_blueprint(ask_bp)
    app.register_blueprint(owner_ask_bp)
    app.register_blueprint(death_bp)
    app.register_blueprint(dead_man_switch_bp)
    app.register_blueprint(notifications_bp)

    @app.cli.command("dead-man-switch-check")
    def dead_man_switch_check():
        """Create due inactivity events and in-app notifications."""
        result = app.extensions["dead_man_switch_service"].process_due_inactivity()
        print(
            "Dead Man's Switch check complete: "
            f"{result['events_created']} events, "
            f"{result['notifications_created']} in-app notifications."
        )

    @app.get("/health")
    def health():
        return jsonify({"status": "ok"}), 200

    return app

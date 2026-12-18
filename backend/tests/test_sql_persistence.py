from datetime import date, datetime, timezone
import json
import importlib.util
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect

from app import create_app
from app.extensions import db
from app.infrastructure.sql_persistence import (
    SQLAlchemyApiState, SQLAlchemyEntryRepository, SQLAlchemyOwnerConversationStore,
    SQLAlchemySummaryStore, SQLAlchemyDerivedVersionRepository, SQLAlchemyPendingReviewRepository,
    SQLAlchemyReleasedLetterReadRepository,
)
from app.models import AccountRecord
from app.ai.model_summaries import SummaryArtifact
from app.policy import parse
from app.services.api_state import AuditRecord
from app.services.diary_service import DiaryService
from app.domain.processing import PersonReference, verify_hash_chain
from app.models.application_persistence import (
    DiaryEntryMentionRecord,
    DiaryEntryNameRecord,
    DiaryEntryRecord,
    DiaryEntryTopicRecord,
    DerivedVersionRecord,
    InactivityEventRecord,
    NotificationAttemptRecord,
    InAppNotificationRecord,
    PendingWritingReviewRecord,
)
from app.domain.writing_modes import DerivedVersion, ReviewSuggestion
from app.domain.processing import DiffSegment
from app.ai.client import FakeModelClient, ModelResponse
from app.services.writing_service import WritingService
from app.errors import AIServiceUnavailable


@pytest.fixture
def sql_app(tmp_path):
    app = create_app(config_overrides={
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{tmp_path / 'ennova.sqlite'}",
        "JWT_SECRET_KEY": "test-secret",
    })
    with app.app_context():
        db.create_all()
        db.session.add(AccountRecord(account_id="owner-a", username="owner", email="owner@example.test",
            owner_id="owner-a", person_id="owner", role="owner", password_hash="test-hash"))
        db.session.commit()
        yield app
        db.session.remove()
        db.drop_all()


def test_diary_rows_reconstruct_hash_and_isolate_owner(sql_app):
    with sql_app.app_context():
        repo = SQLAlchemyEntryRepository()
        service = DiaryService(repo)
        timestamp = datetime(2025, 3, 1, 12, 30, tzinfo=timezone.utc)
        created = service.add_diary_entry("owner-a", "entry-1", "A note #travel", timestamp)
        loaded = repo.get("owner-a", "entry-1")
        assert loaded.entry.created_at.isoformat() == timestamp.isoformat()
        assert loaded.topics == ("travel",)
        assert repo.get("other-owner", "entry-1") is None
        assert verify_hash_chain(tuple(x.chain_entry for x in repo.list_for_owner("owner-a")))
        assert created.chain_entry.digest == repo.head_hash("owner-a")


def test_letter_release_date_tags_and_hash_round_trip(sql_app):
    with sql_app.app_context():
        repo = SQLAlchemyEntryRepository()
        service = DiaryService(repo)
        release = date(2040, 5, 1)
        service.add_letter_entry(
            "owner-a", "letter-1", "A letter #family", "To Maria", "Maria",
            datetime(2025, 3, 1, 12, 30, tzinfo=timezone.utc),
            release_date=release,
        )
        loaded = repo.get("owner-a", "letter-1")
        assert loaded.entry.release_date == release
        assert loaded.entry.status == "private"
        assert db.session.get(DiaryEntryRecord, ("owner-a", "letter-1")).letter_status == "private"
        assert loaded.entry.tags == ("family",)
        assert verify_hash_chain(tuple(x.chain_entry for x in repo.list_for_owner("owner-a")))


def test_released_letter_read_receipt_is_idempotent_and_recipient_scoped(sql_app):
    with sql_app.app_context():
        db.session.add(AccountRecord(
            account_id="recipient-a", username="maria", email="maria@example.test",
            owner_id="owner-a", person_id="maria", role="beneficiary",
            password_hash="test-hash",
        ))
        db.session.commit()
        DiaryService(SQLAlchemyEntryRepository()).add_letter_entry(
            "owner-a",
            "letter-1",
            "A fictional note.",
            "To Maria",
            "maria",
            datetime(2040, 5, 1, 12, 0, tzinfo=timezone.utc),
            release_date=date(2040, 5, 1),
        )
        repository = SQLAlchemyReleasedLetterReadRepository()
        read_at = datetime(2040, 5, 1, 12, 0, tzinfo=timezone.utc)
        assert repository.is_read("owner-a", "letter-1", "recipient-a") is False
        repository.mark_read("owner-a", "letter-1", "recipient-a", read_at)
        repository.mark_read("owner-a", "letter-1", "recipient-a", read_at)
        assert repository.is_read("owner-a", "letter-1", "recipient-a") is True
        assert repository.is_read("owner-a", "letter-1", "owner-a") is False


def test_mentioned_account_ids_round_trip_and_are_immutable(sql_app):
    with sql_app.app_context():
        db.session.add(AccountRecord(account_id="account-b", username="b", email="b@example.test",
            owner_id="owner-a", person_id="b", role="beneficiary", password_hash="test-hash"))
        db.session.commit()
        service = DiaryService(SQLAlchemyEntryRepository())
        created = service.add_diary_entry("owner-a", "mentioned", "A private note.",
            datetime(2025, 3, 1, 12, 30, tzinfo=timezone.utc), mentioned_account_ids=("account-b",))
        db.session.remove()
        loaded = SQLAlchemyEntryRepository().get("owner-a", "mentioned")
        assert loaded.mentioned_account_ids == ("account-b",)
        assert loaded.chain_entry.digest == created.chain_entry.digest
        assert verify_hash_chain(tuple(x.chain_entry for x in SQLAlchemyEntryRepository().list_for_owner("owner-a")))
        evidence = db.session.get(DiaryEntryMentionRecord, ("owner-a", "mentioned", 0))
        evidence.account_id = "owner-a"
        with pytest.raises(ValueError, match="append-only"):
            db.session.flush()
        db.session.rollback()


def test_entries_remain_readable_before_additive_mentions_migration(sql_app):
    with sql_app.app_context():
        repository = SQLAlchemyEntryRepository()
        DiaryService(repository).add_diary_entry(
            "owner-a", "legacy-entry", "An existing entry.",
            datetime(2025, 3, 1, 12, 30, tzinfo=timezone.utc),
        )
        db.session.remove()
        DiaryEntryMentionRecord.__table__.drop(db.engine)

        loaded = repository.get("owner-a", "legacy-entry")
        assert loaded.entry.original_content == "An existing entry."
        assert loaded.mentioned_account_ids == ()
        listed = repository.list_for_owner("owner-a")
        assert len(listed) == 1
        assert listed[0].entry.original_content == loaded.entry.original_content


def test_sqlalchemy_rejects_diary_entry_update_and_delete(sql_app):
    with sql_app.app_context():
        service = DiaryService(SQLAlchemyEntryRepository())
        service.add_diary_entry(
            "owner-a",
            "entry-immutable",
            "A note about Alex #family.",
            datetime(2026, 11, 14, 10, tzinfo=timezone.utc),
            (PersonReference("alex", "Alex Smith", ("Alex",)),),
        )
        record = db.session.get(DiaryEntryRecord, ("owner-a", "entry-immutable"))
        record.content = "Edited content."
        with pytest.raises(ValueError, match="append-only"):
            db.session.flush()
        db.session.rollback()

        record = db.session.get(DiaryEntryRecord, ("owner-a", "entry-immutable"))
        db.session.delete(record)
        with pytest.raises(ValueError, match="append-only"):
            db.session.flush()
        db.session.rollback()


@pytest.mark.parametrize(
    ("evidence_model", "field_name", "operation"),
    (
        (DiaryEntryNameRecord, "name", "update"),
        (DiaryEntryNameRecord, "name", "delete"),
        (DiaryEntryTopicRecord, "topic", "update"),
        (DiaryEntryTopicRecord, "topic", "delete"),
    ),
)
def test_sqlalchemy_rejects_related_entry_evidence_update_and_delete(
    sql_app, evidence_model, field_name, operation
):
    with sql_app.app_context():
        service = DiaryService(SQLAlchemyEntryRepository())
        service.add_diary_entry(
            "owner-a",
            "entry-evidence",
            "Alex wrote about #family.",
            datetime(2026, 11, 14, 10, tzinfo=timezone.utc),
            (PersonReference("alex", "Alex Smith", ("Alex",)),),
        )
        evidence = db.session.get(
            evidence_model, ("owner-a", "entry-evidence", 0)
        )
        if operation == "update":
            setattr(evidence, field_name, "Changed evidence")
        else:
            db.session.delete(evidence)
        with pytest.raises(ValueError, match="append-only"):
            db.session.flush()
        db.session.rollback()


def test_derived_versions_are_owner_scoped_append_only_and_preserve_source(sql_app):
    with sql_app.app_context():
        entries = SQLAlchemyEntryRepository()
        original = DiaryService(entries).add_diary_entry(
            "owner-a", "source", "Original text.", datetime(2025, 3, 1, tzinfo=timezone.utc)
        )
        repository = SQLAlchemyDerivedVersionRepository()
        version = DerivedVersion("source", original.chain_entry.digest, "light_fix", "Corrected text.",
                                 (DiffSegment("equal", ""),),
                                 (ReviewSuggestion("missing_terminal_punctuation", 7,
                                                   "Entry is missing terminal punctuation."),))
        first = repository.append("owner-a", "derived-1", version, datetime.now(timezone.utc))
        second = repository.append("owner-a", "derived-2", version, datetime.now(timezone.utc))
        assert first["version"] == version
        assert repository.get("owner-a", "derived-1")["version"] == version
        assert repository.get("other-owner", "derived-1") is None
        assert len(repository.list_for_entry("owner-a", "source")) == 2
        assert repository.list_for_entry("other-owner", "source") == ()
        assert entries.get("owner-a", "source").chain_entry.digest == original.chain_entry.digest
        with pytest.raises(Exception):
            repository.append("owner-a", "derived-1", version, datetime.now(timezone.utc))
        with pytest.raises(ValueError, match="unavailable"):
            repository.append("owner-a", "orphan", DerivedVersion(
                "missing", "digest", "light_fix", "text", ()), datetime.now(timezone.utc))
        row = db.session.get(DerivedVersionRecord, "derived-1")
        row.content = "changed"
        with pytest.raises(ValueError, match="append-only"):
            db.session.flush()
        db.session.rollback()


def test_writing_service_modes_validation_retry_and_owner_isolation(sql_app):
    with sql_app.app_context():
        entries = SQLAlchemyEntryRepository()
        diary = DiaryService(entries)
        original = diary.add_diary_entry("owner-a", "writing-entry", "Original note", datetime.now(timezone.utc))
        repository = SQLAlchemyDerivedVersionRepository()
        verbatim_model = FakeModelClient(())
        pending = SQLAlchemyPendingReviewRepository()
        service = WritingService(diary, verbatim_model, repository, lambda: datetime.now(timezone.utc), pending)
        result = service.process("owner-a", "writing-entry", "verbatim")
        assert result.content == "Original note"
        assert verbatim_model.prompts == []

        fixed = FakeModelClient((ModelResponse(json.dumps({
            "text": json.dumps({"content": "Original note.", "suggestions": []}),
            "citation_ids": [],
        })),))
        service = WritingService(diary, fixed, repository, lambda: datetime.now(timezone.utc), pending)
        first = service.process("owner-a", "writing-entry", "light_fix")
        second = service.process("owner-a", "writing-entry", "light_fix")
        assert len(fixed.prompts) == 1
        assert first.version_id == second.version_id
        assert first.content == "Original note."
        assert len(repository.list_for_entry("owner-a", "writing-entry")) == 1

        review_client = FakeModelClient((ModelResponse(json.dumps({
            "text": json.dumps({"content": "Suggested note.", "suggestions": ["Add terminal punctuation."]}),
            "citation_ids": [],
        })),))
        review_service = WritingService(diary, review_client, repository, lambda: datetime.now(timezone.utc), pending)
        review = review_service.process("owner-a", "writing-entry", "review")
        assert review.pending and review.suggestions == ("Add terminal punctuation.",)
        assert len(repository.list_for_entry("owner-a", "writing-entry")) == 1
        assert review.review_id
        assert pending.get("owner-a", review.review_id)["status"] == "pending"
        assert repository.get("someone-else", first.version_id) is None
        assert diary.get_entry("owner-a", "writing-entry").entry.original_content == "Original note"
        assert diary.get_entry("owner-a", "writing-entry").chain_entry.digest == original.chain_entry.digest

        bad = WritingService(diary, FakeModelClient((ModelResponse("not json"),)), repository,
                             lambda: datetime.now(timezone.utc), pending)
        diary.add_diary_entry("owner-a", "bad-review", "Text", datetime.now(timezone.utc))
        with pytest.raises(AIServiceUnavailable):
            bad.process("owner-a", "bad-review", "review")
        failing = WritingService(diary, FakeModelClient(()), repository, lambda: datetime.now(timezone.utc), pending)
        with pytest.raises(AIServiceUnavailable):
            failing.process("owner-a", "bad-review", "review")
        with pytest.raises(ValueError, match="unavailable"):
            service.process("other-owner", "writing-entry", "light_fix")


def test_pending_review_durable_resolution_lifecycle(sql_app):
    with sql_app.app_context():
        diary = DiaryService(SQLAlchemyEntryRepository())
        source = diary.add_diary_entry("owner-a", "review-source", "Original", datetime.now(timezone.utc))
        repo = SQLAlchemyPendingReviewRepository()
        now = datetime.now(timezone.utc)
        item = repo.append_pending("owner-a", "review-1", "review-source", source.chain_entry.digest,
                                   "Proposed", ("Suggestion",), now)
        db.session.remove()
        assert repo.get("owner-a", "review-1")["content"] == "Proposed"
        assert repo.get("other", "review-1") is None
        assert len(repo.list_for_entry("owner-a", "review-source")) == 1
        with pytest.raises(ValueError, match="unavailable"):
            repo.append_pending("other", "review-other", "review-source", source.chain_entry.digest, "x", (), now)
        with pytest.raises(ValueError, match="digest"):
            repo.append_pending("owner-a", "review-bad", "review-source", "bad", "x", (), now)

        accepted = repo.accept("owner-a", "review-1", approved_content="Approved", now=now)
        assert accepted["status"] == "accepted" and accepted["accepted_version_id"]
        assert SQLAlchemyDerivedVersionRepository().get("owner-a", accepted["accepted_version_id"])["version"].text == "Approved"
        with pytest.raises(ValueError, match="resolved"):
            repo.accept("owner-a", "review-1", approved_content="Again", now=now)
        assert diary.get_entry("owner-a", "review-source").chain_entry.digest == source.chain_entry.digest

        rejected = repo.append_pending("owner-a", "review-2", "review-source", source.chain_entry.digest, "Proposal", (), now)
        repo.reject("owner-a", "review-2", now=now)
        with pytest.raises(ValueError, match="resolved"):
            repo.accept("owner-a", "review-2", approved_content="No", now=now)
        with pytest.raises(ValueError, match="resolved"):
            repo.reject("owner-a", "review-1", now=now)
        row = db.session.get(PendingWritingReviewRecord, "review-2")
        row.proposed_content = "mutated"
        with pytest.raises(ValueError, match="immutable"):
            db.session.flush()
        db.session.rollback()


def test_access_state_summaries_and_owner_context_are_durable(sql_app):
    with sql_app.app_context():
        state = SQLAlchemyApiState()
        DiaryService(SQLAlchemyEntryRepository()).add_diary_entry(
            "owner-a", "entry-x", "Some recorded text.", datetime.now(timezone.utc)
        )
        state.accept_policy("owner-a", "protocol maria:\n", parse("protocol maria:\n"), datetime.now(timezone.utc))
        state.add_audit(AuditRecord("owner-a", "owner-a", "policy_update", "accepted", datetime.now(timezone.utc)))
        state.trigger("owner-a")
        SQLAlchemySummaryStore().put(SummaryArtifact("owner-a", "entry-x", "derived", "digest"))
        conversations = SQLAlchemyOwnerConversationStore()
        conversation_id, _ = conversations.start_or_load("owner-a", None)
        conversations.record_question("owner-a", conversation_id, "first question")
        db.session.remove()

        state = SQLAlchemyApiState()
        assert state.active_policy("owner-a").version == 1
        assert state.is_triggered("owner-a")
        assert len(state.audits()) == 1
        assert SQLAlchemySummaryStore().get("owner-a", "entry-x").text == "derived"
        assert conversations.start_or_load("owner-a", conversation_id)[1] == ("first question",)
        with pytest.raises(ValueError, match="unavailable"):
            conversations.start_or_load("other-owner", conversation_id)


def test_forward_migrations_apply_to_disposable_sqlite():
    backend = Path(__file__).parents[1]
    revisions = sorted((backend / "migrations" / "versions").glob("*.py"))
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        context = MigrationContext.configure(connection)
        with Operations.context(context):
            for index, path in enumerate(revisions):
                spec = importlib.util.spec_from_file_location(f"migration_{index}", path)
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                module.upgrade()
        tables = set(inspect(connection).get_table_names())
    assert {"accounts", "invitations", "diary_entries", "policy_versions",
            "owner_conversations", "audit_events", "diary_entry_mentions",
            "derived_versions", "pending_writing_reviews",
            "in_app_notifications"}.issubset(tables)


def test_in_app_notification_migration_backfills_existing_attempts(sql_app):
    with sql_app.app_context():
        db.session.add(AccountRecord(
            account_id="trustee-a",
            username="trustee",
            email="trustee@example.test",
            owner_id="owner-a",
            person_id="trustee",
            role="beneficiary",
            password_hash="test-hash",
        ))
        timestamp = datetime(2040, 5, 1, tzinfo=timezone.utc)
        db.session.add(InactivityEventRecord(
            event_id="event-legacy",
            owner_id="owner-a",
            baseline_at=timestamp,
            threshold_at=timestamp,
            notified_at=timestamp,
        ))
        db.session.add(NotificationAttemptRecord(
            notification_id="notice-legacy",
            event_id="event-legacy",
            owner_id="owner-a",
            recipient_account_id="trustee-a",
            notification_type="trustee_inactivity",
            status="submitted",
            attempts=1,
        ))
        db.session.commit()
        InAppNotificationRecord.__table__.drop(db.engine)
        db.session.remove()

        migration_path = (
            Path(__file__).parents[1]
            / "migrations"
            / "versions"
            / "20261215_01_in_app_notifications.py"
        )
        spec = importlib.util.spec_from_file_location(
            "in_app_notifications_migration", migration_path
        )
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with db.engine.begin() as connection:
            context = MigrationContext.configure(connection)
            with Operations.context(context):
                module.upgrade()

        notification = db.session.get(InAppNotificationRecord, "notice-legacy")
        assert notification is not None
        assert notification.recipient_account_id == "trustee-a"
        assert notification.notification_type == "trustee_inactivity"
        assert notification.created_at.replace(tzinfo=timezone.utc) == timestamp

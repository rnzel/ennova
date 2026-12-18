"""SQLAlchemy repositories for durable diary, access state and AI context."""
from datetime import datetime, timezone
import json
from uuid import uuid4

from sqlalchemy import inspect, select, func, update
from sqlalchemy.exc import IntegrityError

from app.extensions import db
from app.models.account_persistence import AccountRecord
from app.models.application_persistence import (
    AuditEventRecord, DiaryEntryMentionRecord, DiaryEntryNameRecord, DiaryEntryRecord, DiaryEntryTopicRecord, DerivedSummaryRecord, DerivedVersionRecord,
    OwnerConversationRecord, OwnerLifecycleRecord, OwnerQuestionRecord, PendingWritingReviewRecord,
    PolicyVersionRecord,
    ReleasedLetterReadRecord,
    TrusteeReportRecord,
)
from app.domain.diary import DiaryEntry, EntryRepository, LetterEntry, StoredEntry
from app.domain.processing import ChainedEntry, EntryData
from app.services.api_state import AuditRecord, PolicyVersion
from app.policy import parse
from app.ai.model_summaries import SummaryArtifact
from app.domain.writing_modes import DerivedVersion, ReviewSuggestion
from app.domain.processing import DiffSegment


def _aware(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def _utc_naive(value):
    if not isinstance(value, datetime) or value.tzinfo is None:
        raise ValueError("read timestamp must be timezone-aware.")
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def _stored(row, *, mentions_enabled=True):
    timestamp = datetime.fromisoformat(row.source_timestamp)
    metadata = [("entry_id", row.entry_id), ("owner_id", row.owner_id), ("kind", row.kind)]
    metadata.extend(("name", item.name) for item in row.names)
    metadata.extend(("topic", item.topic) for item in row.topics)
    mention_rows = row.mentions if mentions_enabled else ()
    metadata.extend(("mentioned_account_id", item.account_id) for item in mention_rows)
    if row.kind == "diary" and row.title is not None:
        metadata.append(("title", row.title))
    if row.kind == "letter":
        if row.release_date is None:
            raise ValueError("Stored letter is missing its required release date.")
        metadata.extend((("title", row.title), ("recipient", row.recipient),
                         ("release_date", row.release_date.isoformat())))
    data = EntryData(row.content, timestamp, tuple(metadata))
    tags = tuple(x.topic for x in row.topics)
    entry = (LetterEntry(row.entry_id, timestamp, row.content, row.title, row.recipient,
                         row.release_date, tags, status=row.letter_status)
             if row.kind == "letter" else DiaryEntry(row.entry_id, timestamp, row.content, tags, row.title))
    return StoredEntry(row.owner_id, entry, tuple(x.name for x in row.names),
                       tuple(x.topic for x in row.topics),
                       ChainedEntry(data, row.previous_hash, row.digest),
                       tuple(x.account_id for x in mention_rows))


class SQLAlchemyEntryRepository(EntryRepository):
    """Owner scoped append-only repository. Database rows retain exact hash inputs."""
    @staticmethod
    def _mentions_enabled():
        return inspect(db.engine).has_table("diary_entry_mentions")

    def append(self, record):
        if not isinstance(record, StoredEntry):
            raise TypeError("record must be a StoredEntry.")
        if record.mentioned_account_ids and not self._mentions_enabled():
            raise RuntimeError("The database must be upgraded before saving account mentions.")
        try:
            # Serialize chain appends for one owner. The unique sequence constraint is
            # the final guard if a dialect cannot provide row-level locking.
            db.session.execute(select(AccountRecord.account_id).where(
                AccountRecord.account_id == record.owner_id).with_for_update()).scalar_one()
            last = db.session.execute(select(DiaryEntryRecord).where(
                DiaryEntryRecord.owner_id == record.owner_id).order_by(
                    DiaryEntryRecord.sequence.desc()).limit(1)).scalar_one_or_none()
            expected = last.digest if last else ""
            if expected != record.chain_entry.previous_hash:
                raise ValueError("The hash record does not extend this owner's chain.")
            if db.session.get(DiaryEntryRecord, (record.owner_id, record.entry.entry_id)):
                raise ValueError(f"Entry ID already exists: {record.entry.entry_id}")
            row = DiaryEntryRecord(
                owner_id=record.owner_id, entry_id=record.entry.entry_id,
                sequence=(last.sequence + 1 if last else 1), kind=record.entry.kind,
                content=record.entry.original_content,
                source_timestamp=record.entry.created_at.isoformat(),
                created_at=record.entry.created_at, title=getattr(record.entry, "title", None),
                recipient=getattr(record.entry, "recipient", None),
                release_date=getattr(record.entry, "release_date", None),
                letter_status=getattr(record.entry, "status", None),
                previous_hash=record.chain_entry.previous_hash, digest=record.chain_entry.digest)
            row.names = [DiaryEntryNameRecord(ordinal=i, name=x) for i, x in enumerate(record.names)]
            row.topics = [DiaryEntryTopicRecord(ordinal=i, topic=x) for i, x in enumerate(record.topics)]
            row.mentions = [DiaryEntryMentionRecord(ordinal=i, account_id=x) for i, x in enumerate(record.mentioned_account_ids)]
            db.session.add(row)
            db.session.commit()
        except Exception:
            db.session.rollback()
            raise

    def get(self, owner_id, entry_id):
        row = db.session.get(DiaryEntryRecord, (owner_id, entry_id))
        return _stored(row, mentions_enabled=self._mentions_enabled()) if row else None

    def list_for_owner(self, owner_id):
        rows = db.session.execute(select(DiaryEntryRecord).where(
            DiaryEntryRecord.owner_id == owner_id).order_by(DiaryEntryRecord.sequence)).scalars()
        mentions_enabled = self._mentions_enabled()
        return tuple(_stored(row, mentions_enabled=mentions_enabled) for row in rows)

    def head_hash(self, owner_id):
        return db.session.execute(select(DiaryEntryRecord.digest).where(
            DiaryEntryRecord.owner_id == owner_id).order_by(
                DiaryEntryRecord.sequence.desc()).limit(1)).scalar_one_or_none()


class SQLAlchemyApiState:
    """Durable accepted policy versions, one-way lifecycle trigger and audit events."""
    def active_policy(self, owner_id):
        row = db.session.execute(select(PolicyVersionRecord).where(
            PolicyVersionRecord.owner_id == owner_id).order_by(
                PolicyVersionRecord.version.desc()).limit(1)).scalar_one_or_none()
        return PolicyVersion(row.version, row.source, parse(row.source), _aware(row.created_at)) if row else None

    def accept_policy(self, owner_id, source, policy, created_at):
        try:
            db.session.execute(select(AccountRecord.account_id).where(
                AccountRecord.account_id == owner_id).with_for_update()).scalar_one()
            latest = db.session.execute(select(func.max(PolicyVersionRecord.version)).where(
                PolicyVersionRecord.owner_id == owner_id)).scalar_one() or 0
            row = PolicyVersionRecord(owner_id=owner_id, version=latest + 1,
                                      source=source, created_at=created_at)
            db.session.add(row)
            db.session.commit()
            return PolicyVersion(row.version, source, policy, created_at)
        except Exception:
            db.session.rollback()
            raise

    def is_triggered(self, owner_id):
        return db.session.get(OwnerLifecycleRecord, owner_id) is not None

    def trigger(self, owner_id, triggered_at=None, audit_record=None):
        try:
            db.session.execute(
                select(AccountRecord.account_id)
                .where(AccountRecord.account_id == owner_id)
                .with_for_update()
            ).scalar_one()
            if not self.is_triggered(owner_id):
                db.session.add(OwnerLifecycleRecord(
                    owner_id=owner_id,
                    death_triggered_at=triggered_at or datetime.now(timezone.utc),
                ))
                db.session.execute(
                    update(TrusteeReportRecord)
                    .where(
                        TrusteeReportRecord.owner_id == owner_id,
                        TrusteeReportRecord.status == "pending",
                    )
                    .values(
                        status="triggered",
                        active_death_event_id=None,
                        resolved_at=_utc_naive(triggered_at or datetime.now(timezone.utc)),
                        resolved_by=owner_id,
                    )
                )
                if audit_record is not None:
                    db.session.add(AuditEventRecord(
                        actor_id=audit_record.actor_id,
                        owner_id=audit_record.owner_id,
                        action=audit_record.action,
                        status=audit_record.status,
                        resource_id=audit_record.resource_id,
                        created_at=audit_record.created_at,
                    ))
                db.session.commit()
        except Exception:
            db.session.rollback()
            raise

    def add_audit(self, record):
        db.session.add(AuditEventRecord(actor_id=record.actor_id, owner_id=record.owner_id,
            action=record.action, status=record.status, resource_id=record.resource_id,
            created_at=record.created_at))
        db.session.commit()

    def audits(self):
        rows = db.session.execute(select(AuditEventRecord).order_by(AuditEventRecord.event_id)).scalars()
        return tuple(AuditRecord(x.actor_id, x.owner_id, x.action, x.status, _aware(x.created_at), x.resource_id) for x in rows)


class SQLAlchemySummaryStore:
    def get(self, owner_id, entry_id):
        row = db.session.get(DerivedSummaryRecord, (owner_id, entry_id))
        return SummaryArtifact(row.owner_id, row.entry_id, row.text, row.source_digest) if row else None

    def put(self, artifact):
        row = db.session.get(DerivedSummaryRecord, (artifact.owner_id, artifact.entry_id))
        if row is None:
            row = DerivedSummaryRecord(owner_id=artifact.owner_id, entry_id=artifact.entry_id)
            db.session.add(row)
        row.text, row.source_digest = artifact.text, artifact.source_digest
        db.session.commit()


class SQLAlchemyReleasedLetterReadRepository:
    """Persist idempotent, account-scoped Letter of Wishes read receipts."""

    def is_read(self, owner_id, entry_id, account_id):
        return db.session.get(
            ReleasedLetterReadRecord, (owner_id, entry_id, account_id)
        ) is not None

    def mark_read(self, owner_id, entry_id, account_id, read_at):
        if self.is_read(owner_id, entry_id, account_id):
            return
        row = ReleasedLetterReadRecord(
            owner_id=owner_id,
            entry_id=entry_id,
            account_id=account_id,
            read_at=_utc_naive(read_at),
        )
        db.session.add(row)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            if self.is_read(owner_id, entry_id, account_id):
                return
            raise


class SQLAlchemyDerivedVersionRepository:
    """Owner-scoped append-only persistence for writing-mode results."""
    @staticmethod
    def _version(row):
        changes = tuple(DiffSegment(**item) for item in json.loads(row.changes_json))
        suggestions = tuple(ReviewSuggestion(**item) for item in json.loads(row.suggestions_json))
        return {
            "version_id": row.version_id,
            "owner_id": row.owner_id,
            "created_at": _aware(row.created_at),
            "version": DerivedVersion(row.entry_id, row.source_digest, row.mode_name,
                                       row.content, changes, suggestions),
        }

    def append(self, owner_id, version_id, version, created_at):
        if not isinstance(version, DerivedVersion):
            raise TypeError("version must be a DerivedVersion.")
        if not isinstance(owner_id, str) or not owner_id.strip():
            raise ValueError("owner_id must be a non-empty string.")
        if not isinstance(version_id, str) or not version_id.strip():
            raise ValueError("version_id must be a non-empty string.")
        if not isinstance(created_at, datetime) or created_at.tzinfo is None:
            raise ValueError("created_at must be timezone-aware.")
        try:
            source = db.session.get(DiaryEntryRecord, (owner_id, version.source_entry_id))
            if source is None:
                raise ValueError("Source entry is unavailable for this owner.")
            if source.digest != version.source_digest:
                raise ValueError("Derived version source digest does not match the entry.")
            row = DerivedVersionRecord(
                version_id=version_id, owner_id=owner_id, entry_id=version.source_entry_id,
                source_digest=version.source_digest, mode_name=version.mode_name,
                content=version.text, created_at=created_at,
                changes_json=json.dumps([{"operation": x.operation, "text": x.text} for x in version.changes]),
                suggestions_json=json.dumps([{"code": x.code, "position": x.position, "message": x.message} for x in version.suggestions]),
            )
            db.session.add(row)
            db.session.commit()
            return self._version(row)
        except Exception:
            db.session.rollback()
            raise

    def get(self, owner_id, version_id):
        row = db.session.get(DerivedVersionRecord, version_id)
        return self._version(row) if row is not None and row.owner_id == owner_id else None

    def list_for_entry(self, owner_id, entry_id):
        rows = db.session.execute(select(DerivedVersionRecord).where(
            DerivedVersionRecord.owner_id == owner_id,
            DerivedVersionRecord.entry_id == entry_id).order_by(
                DerivedVersionRecord.created_at, DerivedVersionRecord.version_id)).scalars()
        return tuple(self._version(row) for row in rows)


class SQLAlchemyPendingReviewRepository:
    """Owner-scoped, durable pending Review proposals and single resolution."""
    @staticmethod
    def _review(row):
        return {"review_id": row.review_id, "owner_id": row.owner_id, "entry_id": row.entry_id,
                "source_digest": row.source_digest, "content": row.proposed_content,
                "suggestions": tuple(json.loads(row.suggestions_json)), "created_at": _aware(row.created_at),
                "status": row.status, "accepted_version_id": row.accepted_version_id,
                "resolved_at": _aware(row.resolved_at) if row.resolved_at else None}

    def append_pending(self, owner_id, review_id, entry_id, source_digest, content, suggestions, created_at):
        source = db.session.get(DiaryEntryRecord, (owner_id, entry_id))
        if source is None:
            raise ValueError("Source entry is unavailable for this owner.")
        if source.digest != source_digest:
            raise ValueError("Review source digest does not match the entry.")
        if not isinstance(created_at, datetime) or created_at.tzinfo is None:
            raise ValueError("created_at must be timezone-aware.")
        try:
            row = PendingWritingReviewRecord(review_id=review_id, owner_id=owner_id, entry_id=entry_id,
                source_digest=source_digest, proposed_content=content,
                suggestions_json=json.dumps(list(suggestions), ensure_ascii=False), created_at=created_at,
                status="pending")
            db.session.add(row)
            db.session.commit()
            return self._review(row)
        except Exception:
            db.session.rollback()
            raise

    def get(self, owner_id, review_id):
        row = db.session.get(PendingWritingReviewRecord, review_id)
        return self._review(row) if row is not None and row.owner_id == owner_id else None

    def list_for_entry(self, owner_id, entry_id):
        rows = db.session.execute(select(PendingWritingReviewRecord).where(
            PendingWritingReviewRecord.owner_id == owner_id,
            PendingWritingReviewRecord.entry_id == entry_id).order_by(
                PendingWritingReviewRecord.created_at, PendingWritingReviewRecord.review_id)).scalars()
        return tuple(self._review(row) for row in rows)

    def _resolve(self, owner_id, review_id, status, now, derived_repository=None, approved_content=None):
        try:
            statement = select(PendingWritingReviewRecord).where(
                PendingWritingReviewRecord.review_id == review_id,
                PendingWritingReviewRecord.owner_id == owner_id).with_for_update()
            row = db.session.execute(statement).scalar_one_or_none()
            if row is None:
                raise ValueError("Review is unavailable.")
            if row.status != "pending":
                raise ValueError("Review has already been resolved.")
            source = db.session.get(DiaryEntryRecord, (owner_id, row.entry_id))
            if source is None or source.digest != row.source_digest:
                raise ValueError("Review source digest is no longer current.")
            if status == "accepted":
                from app.domain.processing import diff
                from app.domain.writing_modes import DerivedVersion
                version_id = uuid4().hex
                version = DerivedVersion(row.entry_id, row.source_digest, "review", approved_content,
                                          diff(source.content, approved_content))
                # Add both records in the same transaction; no inner repository commit.
                derived = DerivedVersionRecord(version_id=version_id, owner_id=owner_id,
                    entry_id=row.entry_id, source_digest=row.source_digest, mode_name="review",
                    content=version.text, created_at=now,
                    changes_json=json.dumps([{"operation": x.operation, "text": x.text} for x in version.changes]),
                    suggestions_json="[]")
                db.session.add(derived)
                row.accepted_version_id = version_id
            row.status, row.resolved_at = status, now
            db.session.info["resolve_pending_review"] = True
            db.session.flush()
            db.session.info.pop("resolve_pending_review", None)
            db.session.commit()
            return self._review(row)
        except Exception:
            db.session.info.pop("resolve_pending_review", None)
            db.session.rollback()
            raise

    def accept(self, owner_id, review_id, derived_version_id=None, *, approved_content, now):
        # ID remains allocated server-side; the optional parameter preserves future call compatibility only.
        if not isinstance(approved_content, str) or not approved_content.strip():
            raise ValueError("Approved content must be non-empty.")
        return self._resolve(owner_id, review_id, "accepted", now, approved_content=approved_content)

    def reject(self, owner_id, review_id, *, now):
        return self._resolve(owner_id, review_id, "rejected", now)


class SQLAlchemyOwnerConversationStore:
    """Persist only bounded user questions; answers/evidence are regenerated per request."""
    def start_or_load(self, owner_id, conversation_id):
        now = datetime.now(timezone.utc)
        if conversation_id is None:
            from uuid import uuid4
            conversation_id = uuid4().hex
            db.session.add(OwnerConversationRecord(conversation_id=conversation_id,
                                                   owner_id=owner_id, updated_at=now))
            db.session.commit()
            return conversation_id, ()
        row = db.session.get(OwnerConversationRecord, conversation_id)
        if row is None or row.owner_id != owner_id:
            raise ValueError("conversation is unavailable")
        questions = db.session.execute(select(OwnerQuestionRecord.question).where(
            OwnerQuestionRecord.conversation_id == conversation_id).order_by(
                OwnerQuestionRecord.question_id.desc()).limit(4)).scalars().all()
        row.updated_at = now
        db.session.commit()
        return conversation_id, tuple(reversed(questions))

    def record_question(self, owner_id, conversation_id, question):
        row = db.session.get(OwnerConversationRecord, conversation_id)
        if row is None or row.owner_id != owner_id:
            raise ValueError("conversation is unavailable")
        db.session.add(OwnerQuestionRecord(conversation_id=conversation_id,
                                           question=question[:500], created_at=datetime.now(timezone.utc)))
        row.updated_at = datetime.now(timezone.utc)
        db.session.flush()
        overflow = db.session.execute(select(OwnerQuestionRecord).where(
            OwnerQuestionRecord.conversation_id == conversation_id).order_by(
                OwnerQuestionRecord.question_id.desc()).offset(4)).scalars().all()
        for item in overflow:
            db.session.delete(item)
        db.session.commit()

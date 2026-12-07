"""Durable application records; immutable diary evidence is append-only."""
from sqlalchemy import event
from app.extensions import db


class DiaryEntryRecord(db.Model):
    __tablename__ = "diary_entries"
    __table_args__ = (
        db.UniqueConstraint("owner_id", "sequence", name="uq_diary_owner_sequence"),
        db.CheckConstraint("kind IN ('diary', 'letter')", name="ck_diary_kind"),
        db.CheckConstraint("(kind = 'letter' AND letter_status = 'private') OR (kind = 'diary' AND letter_status IS NULL)", name="ck_diary_letter_private_status"),
        db.Index("ix_diary_owner_created", "owner_id", "created_at"),
    )
    owner_id = db.Column(db.String(64), db.ForeignKey("accounts.account_id"), primary_key=True)
    entry_id = db.Column(db.String(64), primary_key=True)
    sequence = db.Column(db.Integer, nullable=False)
    kind = db.Column(db.String(16), nullable=False)
    content = db.Column(db.Text, nullable=False)
    source_timestamp = db.Column(db.String(64), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False)
    title = db.Column(db.Text)
    recipient = db.Column(db.Text)
    release_date = db.Column(db.Date)
    letter_status = db.Column(db.String(16))
    previous_hash = db.Column(db.String(64), nullable=False)
    digest = db.Column(db.String(64), nullable=False)
    names = db.relationship("DiaryEntryNameRecord", cascade="all, delete-orphan", order_by="DiaryEntryNameRecord.ordinal")
    topics = db.relationship("DiaryEntryTopicRecord", cascade="all, delete-orphan", order_by="DiaryEntryTopicRecord.ordinal")
    mentions = db.relationship("DiaryEntryMentionRecord", cascade="all, delete-orphan", order_by="DiaryEntryMentionRecord.ordinal")


class DiaryEntryNameRecord(db.Model):
    __tablename__ = "diary_entry_names"
    owner_id = db.Column(db.String(64), primary_key=True)
    entry_id = db.Column(db.String(64), primary_key=True)
    ordinal = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.Text, nullable=False)
    __table_args__ = (db.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),)


class DiaryEntryTopicRecord(db.Model):
    __tablename__ = "diary_entry_topics"
    owner_id = db.Column(db.String(64), primary_key=True)
    entry_id = db.Column(db.String(64), primary_key=True)
    ordinal = db.Column(db.Integer, primary_key=True)
    topic = db.Column(db.Text, nullable=False)
    __table_args__ = (db.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),)


class DiaryEntryMentionRecord(db.Model):
    __tablename__ = "diary_entry_mentions"
    owner_id = db.Column(db.String(64), primary_key=True)
    entry_id = db.Column(db.String(64), primary_key=True)
    ordinal = db.Column(db.Integer, primary_key=True)
    account_id = db.Column(db.String(64), db.ForeignKey("accounts.account_id"), nullable=False)
    __table_args__ = (
        db.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),
        db.UniqueConstraint("owner_id", "entry_id", "account_id", name="uq_entry_mentioned_account"),
    )


class DerivedSummaryRecord(db.Model):
    __tablename__ = "derived_summaries"
    owner_id = db.Column(db.String(64), primary_key=True)
    entry_id = db.Column(db.String(64), primary_key=True)
    text = db.Column(db.Text, nullable=False)
    source_digest = db.Column(db.String(64), nullable=False)
    __table_args__ = (db.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),)


class DerivedVersionRecord(db.Model):
    """Append-only writing result linked to its owner-scoped source entry."""
    __tablename__ = "derived_versions"
    version_id = db.Column(db.String(32), primary_key=True)
    owner_id = db.Column(db.String(64), nullable=False, index=True)
    entry_id = db.Column(db.String(64), nullable=False, index=True)
    source_digest = db.Column(db.String(64), nullable=False)
    mode_name = db.Column(db.String(16), nullable=False)
    content = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False)
    changes_json = db.Column(db.Text, nullable=False)
    suggestions_json = db.Column(db.Text, nullable=False)
    __table_args__ = (
        db.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),
        db.Index("ix_derived_versions_owner_entry", "owner_id", "entry_id"),
    )


class PendingWritingReviewRecord(db.Model):
    """Owner-scoped pending proposal with a one-way resolution state."""
    __tablename__ = "pending_writing_reviews"
    review_id = db.Column(db.String(32), primary_key=True)
    owner_id = db.Column(db.String(64), nullable=False)
    entry_id = db.Column(db.String(64), nullable=False)
    source_digest = db.Column(db.String(64), nullable=False)
    proposed_content = db.Column(db.Text, nullable=False)
    suggestions_json = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False)
    status = db.Column(db.String(16), nullable=False, default="pending")
    accepted_version_id = db.Column(db.String(32), db.ForeignKey("derived_versions.version_id"))
    resolved_at = db.Column(db.DateTime(timezone=True))
    __table_args__ = (
        db.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),
        db.CheckConstraint("status IN ('pending', 'accepted', 'rejected')", name="ck_pending_review_status"),
        db.CheckConstraint("(status = 'accepted' AND accepted_version_id IS NOT NULL AND resolved_at IS NOT NULL) OR (status != 'accepted' AND accepted_version_id IS NULL)", name="ck_pending_review_acceptance"),
        db.Index("ix_pending_reviews_owner_entry", "owner_id", "entry_id"),
    )


class PolicyVersionRecord(db.Model):
    __tablename__ = "policy_versions"
    owner_id = db.Column(db.String(64), db.ForeignKey("accounts.account_id"), primary_key=True)
    version = db.Column(db.Integer, primary_key=True)
    source = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False)


class OwnerLifecycleRecord(db.Model):
    __tablename__ = "owner_lifecycle"
    owner_id = db.Column(db.String(64), db.ForeignKey("accounts.account_id"), primary_key=True)
    death_triggered_at = db.Column(db.DateTime(timezone=True), nullable=False)


class AuditEventRecord(db.Model):
    __tablename__ = "audit_events"
    event_id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    actor_id = db.Column(db.String(64), db.ForeignKey("accounts.account_id"), nullable=False)
    owner_id = db.Column(db.String(64), db.ForeignKey("accounts.account_id"), nullable=False, index=True)
    action = db.Column(db.String(64), nullable=False)
    status = db.Column(db.String(64), nullable=False)
    resource_id = db.Column(db.String(128))
    created_at = db.Column(db.DateTime(timezone=True), nullable=False)


class OwnerConversationRecord(db.Model):
    __tablename__ = "owner_conversations"
    conversation_id = db.Column(db.String(32), primary_key=True)
    owner_id = db.Column(db.String(64), db.ForeignKey("accounts.account_id"), nullable=False, index=True)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, index=True)


class OwnerQuestionRecord(db.Model):
    __tablename__ = "owner_conversation_questions"
    question_id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    conversation_id = db.Column(db.String(32), db.ForeignKey("owner_conversations.conversation_id", ondelete="CASCADE"), nullable=False, index=True)
    question = db.Column(db.String(500), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False)


def _reject_entry_mutation(mapper, connection, target):
    raise ValueError("Diary evidence is append-only and cannot be changed or deleted.")


for _immutable_model in (
    DiaryEntryRecord, DiaryEntryNameRecord, DiaryEntryTopicRecord, DiaryEntryMentionRecord,
    PolicyVersionRecord, OwnerLifecycleRecord, AuditEventRecord, DerivedVersionRecord,
):
    event.listen(_immutable_model, "before_update", _reject_entry_mutation)
    event.listen(_immutable_model, "before_delete", _reject_entry_mutation)


def _guard_pending_review_update(mapper, connection, target):
    from sqlalchemy.orm import object_session
    session = object_session(target)
    state = sa_inspect(target)
    changed = {attr.key for attr in state.attrs if attr.history.has_changes()}
    if not session or not session.info.get("resolve_pending_review") or changed - {"status", "accepted_version_id", "resolved_at"}:
        raise ValueError("Pending review content is immutable; only one resolution is allowed.")


from sqlalchemy import inspect as sa_inspect
event.listen(PendingWritingReviewRecord, "before_update", _guard_pending_review_update)
event.listen(PendingWritingReviewRecord, "before_delete", _reject_entry_mutation)

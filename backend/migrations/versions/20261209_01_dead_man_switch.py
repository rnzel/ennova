"""Persist owner check-ins, trustee reports, and notification attempts."""
from alembic import op
import sqlalchemy as sa


revision = "20261209_01"
down_revision = "20261208_02"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "owner_check_ins",
        sa.Column("owner_id", sa.String(length=64), nullable=False),
        sa.Column("activated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_check_in_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["owner_id"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint("owner_id"),
    )
    op.execute(
        sa.text(
            "INSERT INTO owner_check_ins (owner_id, activated_at, last_check_in_at) "
            "SELECT account_id, CURRENT_TIMESTAMP, NULL FROM accounts WHERE role = 'owner'"
        )
    )
    op.create_table(
        "trustee_assignments",
        sa.Column("owner_id", sa.String(length=64), nullable=False),
        sa.Column("trustee_account_id", sa.String(length=64), nullable=False),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["accounts.account_id"]),
        sa.ForeignKeyConstraint(["trustee_account_id"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint("owner_id"),
    )
    op.create_index(
        "ix_trustee_assignments_trustee_account_id",
        "trustee_assignments",
        ["trustee_account_id"],
    )
    op.create_table(
        "inactivity_events",
        sa.Column("event_id", sa.String(length=32), nullable=False),
        sa.Column("owner_id", sa.String(length=64), nullable=False),
        sa.Column("baseline_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("threshold_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("notified_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recovered_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["owner_id"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint("event_id"),
        sa.UniqueConstraint("owner_id", "baseline_at", name="uq_inactivity_owner_baseline"),
    )
    op.create_index(
        "ix_inactivity_owner_threshold",
        "inactivity_events",
        ["owner_id", "threshold_at"],
    )
    op.create_table(
        "trustee_reports",
        sa.Column("report_id", sa.String(length=32), nullable=False),
        sa.Column("event_id", sa.String(length=32), nullable=False),
        sa.Column("active_death_event_id", sa.String(length=32), nullable=True),
        sa.Column("owner_id", sa.String(length=64), nullable=False),
        sa.Column("trustee_account_id", sa.String(length=64), nullable=False),
        sa.Column("response_type", sa.String(length=32), nullable=False),
        sa.Column("details", sa.String(length=2000), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_by", sa.String(length=64), nullable=True),
        sa.Column("resolution", sa.String(length=2000), nullable=True),
        sa.CheckConstraint(
            "response_type IN ('owner_safe', 'unable_to_contact', 'death_confirmation')",
            name="ck_trustee_report_response_type",
        ),
        sa.CheckConstraint(
            "status IN ('received', 'pending', 'resolved', 'triggered')",
            name="ck_trustee_report_status",
        ),
        sa.ForeignKeyConstraint(["event_id"], ["inactivity_events.event_id"]),
        sa.ForeignKeyConstraint(
            ["active_death_event_id"], ["inactivity_events.event_id"]
        ),
        sa.ForeignKeyConstraint(["owner_id"], ["accounts.account_id"]),
        sa.ForeignKeyConstraint(["trustee_account_id"], ["accounts.account_id"]),
        sa.ForeignKeyConstraint(["resolved_by"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint("report_id"),
        sa.UniqueConstraint(
            "event_id", "response_type", name="uq_trustee_event_response"
        ),
        sa.UniqueConstraint(
            "active_death_event_id", name="uq_trustee_active_death_event"
        ),
    )
    op.create_index(
        "ix_trustee_reports_owner_status", "trustee_reports", ["owner_id", "status"]
    )
    op.create_table(
        "push_tokens",
        sa.Column("token", sa.String(length=256), nullable=False),
        sa.Column("account_id", sa.String(length=64), nullable=False),
        sa.Column("platform", sa.String(length=16), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("platform IN ('ios', 'android')", name="ck_push_token_platform"),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint("token"),
    )
    op.create_index("ix_push_tokens_account_id", "push_tokens", ["account_id"])
    op.create_table(
        "notification_attempts",
        sa.Column("notification_id", sa.String(length=32), nullable=False),
        sa.Column("event_id", sa.String(length=32), nullable=False),
        sa.Column("owner_id", sa.String(length=64), nullable=False),
        sa.Column("recipient_account_id", sa.String(length=64), nullable=False),
        sa.Column("notification_type", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("attempted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("provider_id", sa.String(length=128), nullable=True),
        sa.Column("error_code", sa.String(length=32), nullable=True),
        sa.CheckConstraint(
            "notification_type IN ('owner_inactivity', 'trustee_inactivity', 'trustee_owner_recovered')",
            name="ck_notification_attempt_type",
        ),
        sa.CheckConstraint(
            "status IN ('queued', 'sending', 'submitted', 'failed', 'no_device')",
            name="ck_notification_attempt_status",
        ),
        sa.ForeignKeyConstraint(["event_id"], ["inactivity_events.event_id"]),
        sa.ForeignKeyConstraint(["owner_id"], ["accounts.account_id"]),
        sa.ForeignKeyConstraint(["recipient_account_id"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint("notification_id"),
        sa.UniqueConstraint(
            "event_id",
            "recipient_account_id",
            "notification_type",
            name="uq_notification_event_recipient",
        ),
    )
    op.create_index(
        "ix_notification_attempts_status", "notification_attempts", ["status"]
    )


def downgrade():
    raise RuntimeError("Dead Man's Switch persistence is forward-only.")

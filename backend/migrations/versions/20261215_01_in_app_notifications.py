"""Persist recipient-scoped in-app notifications and backfill existing DMS alerts."""
from alembic import op
import sqlalchemy as sa


revision = "20261215_01"
down_revision = "20261209_01"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "in_app_notifications",
        sa.Column("notification_id", sa.String(length=32), nullable=False),
        sa.Column("event_id", sa.String(length=32), nullable=False),
        sa.Column("owner_id", sa.String(length=64), nullable=False),
        sa.Column("recipient_account_id", sa.String(length=64), nullable=False),
        sa.Column("notification_type", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "notification_type IN ('owner_inactivity', 'trustee_inactivity', 'trustee_owner_recovered')",
            name="ck_in_app_notification_type",
        ),
        sa.ForeignKeyConstraint(["event_id"], ["inactivity_events.event_id"]),
        sa.ForeignKeyConstraint(["owner_id"], ["accounts.account_id"]),
        sa.ForeignKeyConstraint(["recipient_account_id"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint("notification_id"),
        sa.UniqueConstraint(
            "event_id", "recipient_account_id", "notification_type",
            name="uq_in_app_notification_event_recipient",
        ),
    )
    op.create_index(
        "ix_in_app_notifications_recipient_created",
        "in_app_notifications",
        ["recipient_account_id", "created_at"],
    )

    connection = op.get_bind()
    attempts = sa.table(
        "notification_attempts",
        sa.column("notification_id", sa.String),
        sa.column("event_id", sa.String),
        sa.column("owner_id", sa.String),
        sa.column("recipient_account_id", sa.String),
        sa.column("notification_type", sa.String),
        sa.column("attempted_at", sa.DateTime),
    )
    events = sa.table(
        "inactivity_events",
        sa.column("event_id", sa.String),
        sa.column("notified_at", sa.DateTime),
    )
    notifications = sa.table(
        "in_app_notifications",
        sa.column("notification_id", sa.String),
        sa.column("event_id", sa.String),
        sa.column("owner_id", sa.String),
        sa.column("recipient_account_id", sa.String),
        sa.column("notification_type", sa.String),
        sa.column("created_at", sa.DateTime),
    )
    rows = connection.execute(
        sa.select(
            attempts.c.notification_id,
            attempts.c.event_id,
            attempts.c.owner_id,
            attempts.c.recipient_account_id,
            attempts.c.notification_type,
            sa.func.coalesce(attempts.c.attempted_at, events.c.notified_at),
        ).select_from(attempts.join(events, attempts.c.event_id == events.c.event_id))
    ).all()
    if rows:
        connection.execute(
            notifications.insert(),
            [
                {
                    "notification_id": row[0],
                    "event_id": row[1],
                    "owner_id": row[2],
                    "recipient_account_id": row[3],
                    "notification_type": row[4],
                    "created_at": row[5],
                }
                for row in rows
            ],
        )


def downgrade():
    raise RuntimeError("In-app notification persistence is forward-only.")

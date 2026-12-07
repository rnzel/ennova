"""Persist owner-scoped pending writing reviews and their resolution state."""
from alembic import op
import sqlalchemy as sa

revision = "20261202_01"
down_revision = "20261201_01"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "pending_writing_reviews",
        sa.Column("review_id", sa.String(32), nullable=False),
        sa.Column("owner_id", sa.String(64), nullable=False),
        sa.Column("entry_id", sa.String(64), nullable=False),
        sa.Column("source_digest", sa.String(64), nullable=False),
        sa.Column("proposed_content", sa.Text(), nullable=False),
        sa.Column("suggestions_json", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("accepted_version_id", sa.String(32), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('pending', 'accepted', 'rejected')", name="ck_pending_review_status"),
        sa.CheckConstraint("(status = 'accepted' AND accepted_version_id IS NOT NULL AND resolved_at IS NOT NULL) OR (status != 'accepted' AND accepted_version_id IS NULL)", name="ck_pending_review_acceptance"),
        sa.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),
        sa.ForeignKeyConstraint(["accepted_version_id"], ["derived_versions.version_id"]),
        sa.PrimaryKeyConstraint("review_id"),
    )
    op.create_index("ix_pending_reviews_owner_entry", "pending_writing_reviews", ["owner_id", "entry_id"])


def downgrade():
    op.drop_index("ix_pending_reviews_owner_entry", table_name="pending_writing_reviews")
    op.drop_table("pending_writing_reviews")

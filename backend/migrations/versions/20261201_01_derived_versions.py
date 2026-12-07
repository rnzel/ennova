"""Persist append-only writing-mode derived versions."""
from alembic import op
import sqlalchemy as sa

revision = "20261201_01"
down_revision = "20261130_02"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "derived_versions",
        sa.Column("version_id", sa.String(32), nullable=False),
        sa.Column("owner_id", sa.String(64), nullable=False),
        sa.Column("entry_id", sa.String(64), nullable=False),
        sa.Column("source_digest", sa.String(64), nullable=False),
        sa.Column("mode_name", sa.String(16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("changes_json", sa.Text(), nullable=False),
        sa.Column("suggestions_json", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),
        sa.PrimaryKeyConstraint("version_id"),
    )
    op.create_index("ix_derived_versions_owner_id", "derived_versions", ["owner_id"])
    op.create_index("ix_derived_versions_entry_id", "derived_versions", ["entry_id"])
    op.create_index("ix_derived_versions_owner_entry", "derived_versions", ["owner_id", "entry_id"])


def downgrade():
    op.drop_index("ix_derived_versions_owner_entry", table_name="derived_versions")
    op.drop_index("ix_derived_versions_entry_id", table_name="derived_versions")
    op.drop_index("ix_derived_versions_owner_id", table_name="derived_versions")
    op.drop_table("derived_versions")

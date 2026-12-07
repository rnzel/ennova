"""Persist account mentions as hash-bound entry metadata."""
from alembic import op
import sqlalchemy as sa

revision = "20261130_02"
down_revision = "20261130_01"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "diary_entry_mentions",
        sa.Column("owner_id", sa.String(64), nullable=False),
        sa.Column("entry_id", sa.String(64), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("account_id", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(["owner_id", "entry_id"], ["diary_entries.owner_id", "diary_entries.entry_id"]),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint("owner_id", "entry_id", "ordinal"),
        sa.UniqueConstraint("owner_id", "entry_id", "account_id", name="uq_entry_mentioned_account"),
    )


def downgrade():
    op.drop_table("diary_entry_mentions")

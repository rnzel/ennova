"""Persist per-beneficiary read status for released Letters of Wishes."""
from alembic import op
import sqlalchemy as sa


revision = "20261208_02"
down_revision = "20261208_01"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "released_letter_reads",
        sa.Column("owner_id", sa.String(length=64), nullable=False),
        sa.Column("entry_id", sa.String(length=64), nullable=False),
        sa.Column("account_id", sa.String(length=64), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id", "entry_id"],
            ["diary_entries.owner_id", "diary_entries.entry_id"],
        ),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.account_id"]),
        sa.PrimaryKeyConstraint(
            "owner_id", "entry_id", "account_id",
            name="pk_released_letter_reads",
        ),
    )
    op.create_index(
        "ix_released_letter_reads_account",
        "released_letter_reads",
        ["account_id"],
    )


def downgrade():
    op.drop_index(
        "ix_released_letter_reads_account",
        table_name="released_letter_reads",
    )
    op.drop_table("released_letter_reads")

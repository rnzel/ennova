"""Record private status for finalized Letters of Wishes."""
from alembic import op
import sqlalchemy as sa


revision = "20261205_01"
down_revision = "20261202_01"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("diary_entries", sa.Column("letter_status", sa.String(16), nullable=True))
    op.execute("UPDATE diary_entries SET letter_status = 'private' WHERE kind = 'letter'")
    with op.batch_alter_table("diary_entries") as batch:
        batch.create_check_constraint(
            "ck_diary_letter_private_status",
            "(kind = 'letter' AND letter_status = 'private') OR "
            "(kind = 'diary' AND letter_status IS NULL)",
        )


def downgrade():
    with op.batch_alter_table("diary_entries") as batch:
        batch.drop_constraint("ck_diary_letter_private_status", type_="check")
        batch.drop_column("letter_status")

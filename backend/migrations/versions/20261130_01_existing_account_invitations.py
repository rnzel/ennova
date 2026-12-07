"""Support invitations to registered accounts and accepted relationships."""
from alembic import op
import sqlalchemy as sa

revision = "20261130_01"
down_revision = "20261128_01"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("invitations", sa.Column("target_account_id", sa.String(64), nullable=True))
    op.add_column("invitations", sa.Column("relationship", sa.String(64), nullable=True))
    op.add_column("invitations", sa.Column("status", sa.String(16), nullable=False, server_default="pending"))
    with op.batch_alter_table("invitations") as batch:
        batch.create_foreign_key("fk_invitations_target_account", "accounts", ["target_account_id"], ["account_id"])
    op.create_index("ix_invitations_target_status", "invitations", ["target_account_id", "status"])
    op.create_table(
        "beneficiary_relationships",
        sa.Column("owner_id", sa.String(64), sa.ForeignKey("accounts.account_id"), primary_key=True),
        sa.Column("account_id", sa.String(64), sa.ForeignKey("accounts.account_id"), primary_key=True),
        sa.Column("person_id", sa.String(64), nullable=False),
        sa.Column("relationship", sa.String(64), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("owner_id", "account_id", name="uq_beneficiary_relationship"),
    )


def downgrade():
    op.drop_table("beneficiary_relationships")
    op.drop_index("ix_invitations_target_status", table_name="invitations")
    with op.batch_alter_table("invitations") as batch:
        batch.drop_constraint("fk_invitations_target_account", type_="foreignkey")
    op.drop_column("invitations", "status")
    op.drop_column("invitations", "relationship")
    op.drop_column("invitations", "target_account_id")

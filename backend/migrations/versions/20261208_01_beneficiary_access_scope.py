"""Store the selected access scope on invitations and accepted relationships."""
from alembic import op
import sqlalchemy as sa

revision = "20261208_01"
down_revision = "20261205_01"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("invitations", sa.Column("access_scope", sa.String(20), nullable=False, server_default="MENTIONED_ONLY"))
    op.add_column("beneficiary_relationships", sa.Column("access_scope", sa.String(20), nullable=False, server_default="MENTIONED_ONLY"))
    with op.batch_alter_table("invitations") as batch:
        batch.create_check_constraint("ck_invitation_access_scope", "access_scope IN ('MENTIONED_ONLY', 'ALL_ENTRIES')")
    with op.batch_alter_table("beneficiary_relationships") as batch:
        batch.create_check_constraint("ck_beneficiary_access_scope", "access_scope IN ('MENTIONED_ONLY', 'ALL_ENTRIES')")
    # Older anonymous invitation registrations were represented by beneficiary
    # accounts without a relationship row. Materialize those existing links.
    op.execute(sa.text(
        "INSERT INTO beneficiary_relationships "
        "(owner_id, account_id, person_id, relationship, accepted_at, access_scope) "
        "SELECT a.owner_id, a.account_id, a.person_id, 'beneficiary', a.created_at, 'MENTIONED_ONLY' "
        "FROM accounts a WHERE a.role = 'beneficiary' "
        "AND NOT EXISTS (SELECT 1 FROM beneficiary_relationships r "
        "WHERE r.owner_id = a.owner_id AND r.account_id = a.account_id)"
    ))


def downgrade():
    with op.batch_alter_table("beneficiary_relationships") as batch:
        batch.drop_constraint("ck_beneficiary_access_scope", type_="check")
        batch.drop_column("access_scope")
    with op.batch_alter_table("invitations") as batch:
        batch.drop_constraint("ck_invitation_access_scope", type_="check")
        batch.drop_column("access_scope")

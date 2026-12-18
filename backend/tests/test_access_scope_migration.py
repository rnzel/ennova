"""Verify the additive scope migration retains and backfills relationships."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def test_scope_migration_preserves_links_and_backfills_older_beneficiaries():
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE accounts (account_id VARCHAR(64) PRIMARY KEY, owner_id VARCHAR(64), person_id VARCHAR(64), role VARCHAR(16), created_at DATETIME)")
        connection.exec_driver_sql("CREATE TABLE invitations (code_hash VARCHAR(64) PRIMARY KEY)")
        connection.exec_driver_sql("CREATE TABLE beneficiary_relationships (owner_id VARCHAR(64) NOT NULL, account_id VARCHAR(64) NOT NULL, person_id VARCHAR(64) NOT NULL, relationship VARCHAR(64) NOT NULL, accepted_at DATETIME NOT NULL, PRIMARY KEY (owner_id, account_id))")
        connection.exec_driver_sql("INSERT INTO accounts VALUES ('owner', NULL, 'owner', 'owner', '2026-01-01')")
        connection.exec_driver_sql("INSERT INTO accounts VALUES ('legacy_beneficiary', 'owner', 'maria', 'beneficiary', '2026-02-01')")
        connection.exec_driver_sql("INSERT INTO accounts VALUES ('linked_beneficiary', 'owner', 'nora', 'beneficiary', '2026-03-01')")
        connection.exec_driver_sql("INSERT INTO beneficiary_relationships VALUES ('owner', 'linked_beneficiary', 'nora', 'daughter', '2026-03-02')")

        migration_path = Path(__file__).parents[1] / "migrations" / "versions" / "20261208_01_beneficiary_access_scope.py"
        spec = spec_from_file_location("access_scope_migration", migration_path)
        migration = module_from_spec(spec)
        spec.loader.exec_module(migration)
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()

        rows = connection.execute(sa.text(
            "SELECT account_id, access_scope FROM beneficiary_relationships ORDER BY account_id"
        )).all()
        assert rows == [
            ("legacy_beneficiary", "MENTIONED_ONLY"),
            ("linked_beneficiary", "MENTIONED_ONLY"),
        ]
        invitation_columns = {column["name"] for column in sa.inspect(connection).get_columns("invitations")}
        assert "access_scope" in invitation_columns

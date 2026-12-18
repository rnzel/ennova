"""Verify the read-state migration creates an owner-scoped receipt table."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def test_released_letter_reads_migration_creates_scoped_receipts():
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE TABLE accounts (account_id VARCHAR(64) PRIMARY KEY)"
        )
        connection.exec_driver_sql(
            "CREATE TABLE diary_entries (owner_id VARCHAR(64), entry_id VARCHAR(64), "
            "PRIMARY KEY (owner_id, entry_id))"
        )
        migration_path = (
            Path(__file__).parents[1]
            / "migrations"
            / "versions"
            / "20261208_02_released_letter_reads.py"
        )
        spec = spec_from_file_location("released_letter_reads_migration", migration_path)
        migration = module_from_spec(spec)
        spec.loader.exec_module(migration)
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()

        columns = {
            column["name"]
            for column in sa.inspect(connection).get_columns("released_letter_reads")
        }
        assert columns == {"owner_id", "entry_id", "account_id", "read_at"}
        primary_key = sa.inspect(connection).get_pk_constraint("released_letter_reads")
        assert primary_key["constrained_columns"] == ["owner_id", "entry_id", "account_id"]
        foreign_keys = sa.inspect(connection).get_foreign_keys("released_letter_reads")
        assert {tuple(key["constrained_columns"]) for key in foreign_keys} == {
            ("account_id",),
            ("owner_id", "entry_id"),
        }

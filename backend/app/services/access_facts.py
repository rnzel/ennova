# ENNOVA (Alaala) – Team members: [Full name] – Front End; [Full name] – Back End; [Full name] – Q/A; [Full name] – UI/UX Designer; [Full name] – Documentator
# Paradigm: Pure mapping from domain records to Prolog app facts
from __future__ import annotations

from app.domain.diary import LetterEntry, StoredEntry
from app.policy.access_bridge import AppFacts, EntryFact


def build_app_facts(
    owner_id: str,
    records: tuple[StoredEntry, ...],
    registered_people: tuple[str, ...],
    *,
    account_person_ids: tuple[tuple[str, str], ...] = (),
    beneficiary_scopes: tuple[tuple[str, str], ...] = (),
    death_triggered: bool,
    policy_frozen: bool,
) -> AppFacts:
    """Build immutable F5 facts from one owner's stored entries."""
    if not isinstance(owner_id, str) or not owner_id.strip():
        raise ValueError("owner_id must be a non-empty string.")
    if not isinstance(records, tuple) or any(
        not isinstance(record, StoredEntry) for record in records
    ):
        raise TypeError("records must be a tuple of StoredEntry values.")
    if any(record.owner_id != owner_id for record in records):
        raise ValueError("records must belong to the requested owner.")
    if not isinstance(registered_people, tuple) or any(
        not isinstance(person, str) or not person.strip()
        for person in registered_people
    ):
        raise TypeError("registered_people must be a tuple of non-empty names.")
    if not isinstance(death_triggered, bool):
        raise TypeError("death_triggered must be a bool.")
    if not isinstance(policy_frozen, bool):
        raise TypeError("policy_frozen must be a bool.")

    person_id_by_account = dict(account_person_ids)
    if len(person_id_by_account) != len(account_person_ids):
        raise ValueError("account_person_ids must not contain duplicate account IDs.")
    return AppFacts(
        registered_people=tuple(person.casefold() for person in registered_people),
        death_triggered=death_triggered,
        policy_frozen=policy_frozen,
        entries=tuple(
            EntryFact(record.entry.entry_id, record.entry.kind) for record in records
        ),
        entry_mentions=tuple(
            (record.entry.entry_id, name.casefold())
            for record in records
            for name in record.names
        ) + tuple(
            (record.entry.entry_id, person_id_by_account[account_id].casefold())
            for record in records
            for account_id in record.mentioned_account_ids
            if account_id in person_id_by_account
        ),
        entry_tags=tuple(
            (record.entry.entry_id, topic.casefold())
            for record in records
            for topic in record.topics
        ) + tuple(
            (record.entry.entry_id, "letters")
            for record in records
            if isinstance(record.entry, LetterEntry)
        ),
        letters=tuple(
            (record.entry.entry_id, record.entry.title)
            for record in records
            if isinstance(record.entry, LetterEntry)
        ),
        letter_release_dates=tuple(
            (record.entry.entry_id, record.entry.release_date)
            for record in records
            if isinstance(record.entry, LetterEntry)
        ),
        letter_recipients=tuple(
            (record.entry.entry_id, record.entry.recipient)
            for record in records
            if isinstance(record.entry, LetterEntry)
        ),
        beneficiary_scopes=tuple((person.casefold(), scope) for person, scope in beneficiary_scopes),
        selected_beneficiaries=tuple(
            (record.entry.entry_id, person_id_by_account[account_id].casefold())
            for record in records
            for account_id in record.mentioned_account_ids
            if account_id in person_id_by_account
        ),
    )

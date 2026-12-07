from datetime import datetime, timezone

from app.domain.diary import InMemoryEntryRepository
from app.policy import AccessRequest, PrologAccessBridge, parse
from app.services.access_facts import build_app_facts
from app.services.diary_service import DiaryService


def test_explicit_diary_mentions_match_registered_policy_identity(swipl_executable):
    owner_id = "owner-1"
    record = DiaryService(InMemoryEntryRepository()).add_diary_entry(
        owner_id,
        "entry-1",
        "A private memory with no name in its text.",
        datetime(2026, 1, 1, tzinfo=timezone.utc),
        mentioned_account_ids=("account-maria",),
    )
    facts = build_app_facts(
        owner_id,
        (record,),
        ("person_maria",),
        account_person_ids=(("account-maria", "person_maria"),),
        death_triggered=True,
        policy_frozen=True,
    )
    policy = parse(
        "protocol person_maria:\n"
        "    allow full_access for mentioning person_maria\n"
    )
    bridge = PrologAccessBridge(swipl_executable, timeout_seconds=5.0)

    assert ("entry-1", "person_maria") in facts.entry_mentions
    assert bridge.can_access(
        policy,
        facts,
        AccessRequest("person_maria", "entry-1", "verbatim", datetime(2026, 1, 2).date()),
    ) == "allow"


def test_unlinked_mention_does_not_create_a_policy_selector_fact():
    owner_id = "owner-1"
    record = DiaryService(InMemoryEntryRepository()).add_diary_entry(
        owner_id,
        "entry-1",
        "A private memory.",
        datetime(2026, 1, 1, tzinfo=timezone.utc),
        mentioned_account_ids=("unlinked-account",),
    )
    facts = build_app_facts(
        owner_id,
        (record,),
        ("person_maria",),
        account_person_ids=(),
        death_triggered=True,
        policy_frozen=True,
    )

    assert not any(entry_id == "entry-1" and name == "person_maria" for entry_id, name in facts.entry_mentions)

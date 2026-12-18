from datetime import datetime, timezone

from app.domain.diary import InMemoryEntryRepository
from app.policy import AccessRequest, PrologAccessBridge, parse
from app.policy.access_bridge import AppFacts, EntryFact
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
        beneficiary_scopes=(("person_maria", "MENTIONED_ONLY"),),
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


def test_all_entries_scope_allows_unmentioned_and_missing_scope_denies(swipl_executable):
    policy = parse("protocol maria:\n    allow full_access\n")
    facts = AppFacts(
        registered_people=("maria",), death_triggered=True,
        entries=(EntryFact("e1", "diary"),),
        beneficiary_scopes=(("maria", "ALL_ENTRIES"),),
    )
    request = AccessRequest("maria", "e1", "verbatim", datetime(2026, 1, 2).date())
    bridge = PrologAccessBridge(swipl_executable, timeout_seconds=5.0)
    assert bridge.can_access(policy, facts, request) == "allow"
    assert bridge.can_access(policy, AppFacts(
        registered_people=("maria",), death_triggered=True,
        entries=(EntryFact("e1", "diary"),),
    ), request) == "deny"


def test_mentioned_only_requires_explicit_saved_beneficiary_selection(swipl_executable):
    policy = parse("protocol maria:\n    allow full_access\n")
    request = AccessRequest("maria", "e1", "verbatim", datetime(2026, 1, 2).date())
    common = dict(registered_people=("maria",), death_triggered=True,
                  entries=(EntryFact("e1", "diary"),),
                  beneficiary_scopes=(("maria", "MENTIONED_ONLY"),))
    bridge = PrologAccessBridge(swipl_executable, timeout_seconds=5.0)
    assert bridge.can_access(policy, AppFacts(**common, selected_beneficiaries=(("e1", "maria"),)), request) == "allow"
    assert bridge.can_access(policy, AppFacts(**common), request) == "deny"

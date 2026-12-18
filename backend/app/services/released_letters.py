# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Front End; Ranzel Jay Gobris – Back End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting orchestration with Prolog authorization
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Callable

from app.ai.tools import verify_entry
from app.domain.accounts import AccountRole, UserAccount
from app.domain.diary import LetterEntry, StoredEntry
from app.policy import LetterStatusRequest, PrologAccessBridge
from app.services.auth_service import AuthService
from app.services.diary_service import DiaryService


@dataclass(frozen=True, slots=True)
class ReleasedLetterSummary:
    """Metadata for a letter Prolog authorized for this linked recipient."""

    owner_id: str
    entry_id: str
    title: str
    sender_name: str
    release_date: date
    read: bool


@dataclass(frozen=True, slots=True)
class ReleasedLetter:
    """Original letter text after current recipient and release checks pass."""

    summary: ReleasedLetterSummary
    content: str


class ReleasedLetterService:
    """Resolve beneficiary inbox records only through current Prolog policy."""

    def __init__(
        self,
        diary_service: DiaryService,
        auth_service: AuthService,
        api_state,
        facts_builder: Callable,
        bridge: PrologAccessBridge,
        read_repository,
        today: Callable[[], date],
        clock: Callable[[], datetime],
    ) -> None:
        """Create a request-time release service with explicit existing dependencies."""
        self._diary_service = diary_service
        self._auth_service = auth_service
        self._api_state = api_state
        self._facts_builder = facts_builder
        self._bridge = bridge
        self._read_repository = read_repository
        self._today = today
        self._clock = clock

    def list_for_account(
        self, account: UserAccount
    ) -> tuple[ReleasedLetterSummary, ...]:
        """Return only released letters authorized for accepted relationships."""
        summaries: list[ReleasedLetterSummary] = []
        repository = self._auth_service._repository
        for relationship in repository.list_relationships_for_account(account.account_id):
            if relationship.account_id != account.account_id:
                continue
            owner = repository.get_by_account_id(relationship.owner_id)
            if owner is None or owner.role is not AccountRole.OWNER:
                continue
            records = self._diary_service.list_entries(owner.account_id)
            letters = tuple(
                record for record in records if isinstance(record.entry, LetterEntry)
            )
            statuses = self._statuses(owner.account_id, relationship.person_id, letters)
            for record, status in zip(letters, statuses):
                if status != "released":
                    continue
                verify_entry(record)
                entry = record.entry
                summaries.append(
                    ReleasedLetterSummary(
                        owner.account_id,
                        entry.entry_id,
                        entry.title,
                        owner.username,
                        entry.release_date,
                        self._read_repository.is_read(
                            owner.account_id, entry.entry_id, account.account_id
                        ),
                    )
                )
        return tuple(sorted(
            summaries,
            key=lambda item: (
                item.release_date,
                item.sender_name.casefold(),
                item.title.casefold(),
                item.entry_id,
            ),
            reverse=True,
        ))

    def get_for_account(
        self, account: UserAccount, owner_id: str, entry_id: str
    ) -> ReleasedLetter | None:
        """Return original content only for an accepted, currently authorized recipient."""
        repository = self._auth_service._repository
        relationship = next(
            (
                item for item in repository.list_relationships_for_account(account.account_id)
                if item.account_id == account.account_id and item.owner_id == owner_id
            ),
            None,
        )
        if relationship is None:
            return None
        owner = repository.get_by_account_id(owner_id)
        if owner is None or owner.role is not AccountRole.OWNER:
            return None
        record = self._diary_service.get_entry(owner_id, entry_id)
        if record is None or not isinstance(record.entry, LetterEntry):
            return None
        if self._statuses(owner_id, relationship.person_id, (record,)) != ("released",):
            return None
        verify_entry(record)
        entry = record.entry
        summary = ReleasedLetterSummary(
            owner.account_id,
            entry.entry_id,
            entry.title,
            owner.username,
            entry.release_date,
            self._read_repository.is_read(owner.account_id, entry.entry_id, account.account_id),
        )
        return ReleasedLetter(summary, entry.original_content)

    def mark_read(
        self, account: UserAccount, owner_id: str, entry_id: str
    ) -> bool:
        """Record a read only after the same live Prolog release check succeeds."""
        if self.get_for_account(account, owner_id, entry_id) is None:
            return False
        self._read_repository.mark_read(
            owner_id, entry_id, account.account_id, self._clock()
        )
        return True

    def _statuses(
        self, owner_id: str, person_id: str, letters: tuple[StoredEntry, ...]
    ) -> tuple[str, ...]:
        """Ask Prolog to evaluate release date, recipient, scope, and policy together."""
        policy_version = self._api_state.active_policy(owner_id)
        if policy_version is None or not letters:
            return ("none",) * len(letters)
        today = self._today()
        if not isinstance(today, date) or isinstance(today, datetime):
            raise TypeError("today must return a calendar date.")
        facts = self._facts_builder(owner_id)
        requests = tuple(
            LetterStatusRequest(person_id, record.entry.title, today)
            for record in letters
            if isinstance(record.entry, LetterEntry)
        )
        if len(requests) != len(letters):
            return ("none",) * len(letters)
        return self._bridge.letter_status_many(
            policy_version.policy, facts, requests
        )


__all__ = ["ReleasedLetter", "ReleasedLetterService", "ReleasedLetterSummary"]

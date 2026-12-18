# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Front End; Ranzel Jay Gobris – Back End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Object-oriented repository abstraction
from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime, timezone
from threading import RLock

from app.errors import ConflictError, InvalidBeneficiaryError

from .models import Invitation, UserAccount


class UserRepository(ABC):
    """Storage interface used by authentication without database coupling."""

    @abstractmethod
    def add_user(self, account: UserAccount, invitation: Invitation | None = None) -> None:
        """Atomically store an account and optionally consume an invitation."""

    @abstractmethod
    def get_by_username(self, username: str) -> UserAccount | None:
        """Find an account by its normalized username."""

    @abstractmethod
    def get_by_account_id(self, account_id: str) -> UserAccount | None:
        """Find an account by its opaque account identifier."""

    @abstractmethod
    def update_password(self, account_id: str, password_hash: str) -> None:
        """Replace the stored password hash for one account."""

    @abstractmethod
    def get_by_person_id(self, owner_id: str, person_id: str) -> UserAccount | None:
        """Find an account already registered for an owner/person pair."""

    @abstractmethod
    def list_for_owner(self, owner_id: str) -> tuple[UserAccount, ...]:
        """Return accounts registered under one owner."""

    @abstractmethod
    def add_invitation(self, invitation: Invitation, *, now: datetime | None = None) -> None:
        """Store an invitation."""

    @abstractmethod
    def list_invitations(self, owner_id: str) -> tuple[Invitation, ...]:
        """Return all invitations issued by one owner."""

    @abstractmethod
    def find_invitation(self, code_hash: str) -> Invitation | None:
        """Find an invitation by its stored code hash."""

    @abstractmethod
    def mark_invitation_used(self, invitation: Invitation) -> None:
        """Mark one stored invitation as redeemed."""

    def search_accounts(self, query: str, exclude_account_id: str, limit: int) -> tuple[UserAccount, ...]:
        """Return bounded account matches; callers must authenticate and normalize."""
        raise NotImplementedError

    def invitation_for_account(self, invitation_id: str, account_id: str, *, now, accept: bool) -> Invitation:
        """Accept or decline an invitation addressed to this account."""
        raise NotImplementedError

    def list_relationships_for_account(self, account_id: str):
        """List accepted beneficiary links for an account."""
        return ()

    def list_relationships_for_owner(self, owner_id: str):
        """List accepted beneficiary links owned by an account."""
        return ()

    def update_relationship_scope(self, owner_id: str, account_id: str, scope):
        raise NotImplementedError

    def invitations_for_account(self, account_id: str) -> tuple[Invitation, ...]:
        return ()


class InMemoryUserRepository(UserRepository):
    """Small append-only account and invitation repository for domain tests."""

    def __init__(self) -> None:
        """Create empty account and invitation indexes."""
        self._accounts: dict[str, UserAccount] = {}
        self._usernames: dict[str, UserAccount] = {}
        self._owner_people: dict[tuple[str, str], UserAccount] = {}
        self._emails: dict[str, UserAccount] = {}
        self._invitations: list[Invitation] = []
        self._relationships = []
        self._lock = RLock()

    def add_user(self, account: UserAccount, invitation: Invitation | None = None) -> None:
        """Atomically store an account and optionally redeem its invitation."""
        with self._lock:
            if account.username in self._usernames:
                raise ConflictError({"field": "username"})
            if account.email in self._emails:
                raise ConflictError({"field": "email"})
            if (account.owner_id, account.person_id) in self._owner_people:
                raise ConflictError({"field": "person"})
            invitation_index = None
            if invitation is not None:
                invitation_index = next(
                    (i for i, current in enumerate(self._invitations) if current == invitation),
                    None,
                )
                if invitation_index is None or invitation.used:
                    raise InvalidBeneficiaryError({"reason": "invitation_rejected"})
            self._accounts[account.account_id] = account
            self._usernames[account.username] = account
            self._emails[account.email] = account
            self._owner_people[(account.owner_id, account.person_id)] = account
            if invitation_index is not None:
                current = self._invitations[invitation_index]
                self._invitations[invitation_index] = Invitation(
                    current.code_hash, current.owner_id, current.person_id,
                    current.expires_at, used=True, target_account_id=current.target_account_id,
                    relationship=current.relationship, status="accepted",
                    access_scope=current.access_scope,
                )
                from .models import BeneficiaryRelationship
                self._relationships.append(BeneficiaryRelationship(
                    account.owner_id, account.account_id, account.person_id,
                    "beneficiary", datetime.now(timezone.utc), current.access_scope,
                ))

    def get_by_username(self, username: str) -> UserAccount | None:
        """Find an account by normalized username."""
        return self._usernames.get(username)

    def search_accounts(self, query: str, exclude_account_id: str, limit: int) -> tuple[UserAccount, ...]:
        return tuple(sorted((a for a in self._accounts.values() if a.account_id != exclude_account_id and query in a.username), key=lambda a: a.username)[:limit])

    def list_relationships_for_account(self, account_id: str):
        return tuple(r for r in self._relationships if r.account_id == account_id)

    def list_relationships_for_owner(self, owner_id: str):
        return tuple(r for r in self._relationships if r.owner_id == owner_id)

    def invitation_for_account(self, invitation_id: str, account_id: str, *, now, accept: bool) -> Invitation:
        from dataclasses import replace
        from .models import BeneficiaryRelationship
        with self._lock:
            for i, current in enumerate(self._invitations):
                if current.code_hash != invitation_id or current.target_account_id != account_id or current.status != "pending" or current.expires_at <= now:
                    continue
                updated = replace(current, used=True, status="accepted" if accept else "declined")
                self._invitations[i] = updated
                if accept:
                    self._relationships.append(BeneficiaryRelationship(current.owner_id, account_id, current.person_id, current.relationship or "", now, current.access_scope))
                return updated
        raise ValueError("invitation unavailable")

    def update_relationship_scope(self, owner_id: str, account_id: str, scope):
        from dataclasses import replace
        with self._lock:
            for index, link in enumerate(self._relationships):
                if link.owner_id == owner_id and link.account_id == account_id:
                    self._relationships[index] = replace(link, access_scope=scope)
                    return self._relationships[index]
        raise ValueError("beneficiary relationship unavailable")

    def get_by_account_id(self, account_id: str) -> UserAccount | None:
        """Find an account by opaque account identifier."""
        return self._accounts.get(account_id)

    def update_password(self, account_id: str, password_hash: str) -> None:
        from dataclasses import replace

        with self._lock:
            account = self._accounts.get(account_id)
            if account is None:
                raise ValueError("account not found")
            updated = replace(account, password_hash=password_hash)
            self._accounts[account_id] = updated
            self._usernames[updated.username] = updated
            self._owner_people[(updated.owner_id, updated.person_id)] = updated

    def get_by_person_id(self, owner_id: str, person_id: str) -> UserAccount | None:
        """Find an account by owner and casefolded person identity."""
        return self._owner_people.get((owner_id, person_id))

    def list_for_owner(self, owner_id: str) -> tuple[UserAccount, ...]:
        """Return all accounts associated with an owner."""
        return tuple(
            account for account in self._accounts.values() if account.owner_id == owner_id
        )

    def find_invitation(self, code_hash: str) -> Invitation | None:
        """Find an invitation by its stored code hash."""
        for invitation in self._invitations:
            if invitation.code_hash == code_hash:
                return invitation
        return None

    def add_invitation(self, invitation: Invitation, *, now: datetime | None = None) -> None:
        """Append an invitation record."""
        now = now or datetime.now(timezone.utc)
        with self._lock:
            if invitation.target_account_id is not None and any(
                current.owner_id == invitation.owner_id
                and current.target_account_id == invitation.target_account_id
                and current.status == "pending"
                and current.expires_at > now
                for current in self._invitations
            ):
                raise ValueError("invitation already pending")
            self._invitations.append(invitation)

    def list_invitations(self, owner_id: str) -> tuple[Invitation, ...]:
        """Return all invitations for an owner."""
        return tuple(
            invitation
            for invitation in self._invitations
            if invitation.owner_id == owner_id
        )

    def invitations_for_account(self, account_id: str) -> tuple[Invitation, ...]:
        return tuple(i for i in self._invitations if i.target_account_id == account_id)

    def mark_invitation_used(self, invitation: Invitation) -> None:
        """Replace one invitation with its single-use redeemed state."""
        for index, current in enumerate(self._invitations):
            if current == invitation:
                self._invitations[index] = Invitation(
                    current.code_hash,
                    current.owner_id,
                    current.person_id,
                    current.expires_at,
                    used=True,
                    target_account_id=current.target_account_id,
                    relationship=current.relationship,
                    status="accepted",
                    access_scope=current.access_scope,
                )
                return
        raise ValueError("invitation not found")

"""SQLAlchemy implementation of the account repository contract."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.exc import IntegrityError

from app.domain.accounts.models import AccessScope, AccountRole, BeneficiaryRelationship, Invitation, UserAccount
from app.errors import ConflictError, InvalidBeneficiaryError
from app.extensions import db
from app.models.account_persistence import AccountRecord, BeneficiaryRelationshipRecord, InvitationRecord
from app.models.application_persistence import OwnerCheckInRecord

from app.domain.accounts.repository import UserRepository


def _aware(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def _account(row):
    return UserAccount(
        row.account_id, row.username, row.email, row.owner_id, row.person_id,
        AccountRole(row.role), row.password_hash,
    )


def _invitation(row):
    return Invitation(
        row.code_hash, row.owner_id, row.person_id, _aware(row.expires_at), row.used,
        row.target_account_id, row.relationship, row.status, AccessScope(row.access_scope)
    )


def _utc_naive(value):
    """Store timezone-aware instants as UTC in MySQL's timezone-free DATETIME."""
    return value.astimezone(timezone.utc).replace(tzinfo=None)


class SQLAlchemyUserRepository(UserRepository):
    """Persist accounts and invitations in the Flask application's database."""

    def __init__(self, clock=None) -> None:
        self._clock = clock or (lambda: datetime.now(timezone.utc))

    def bind_clock(self, clock) -> None:
        """Use the application server clock for initial owner activation."""
        self._clock = clock

    def add_user(self, account: UserAccount, invitation: Invitation | None = None) -> None:
        try:
            if invitation is not None:
                stored = db.session.get(
                    InvitationRecord, invitation.code_hash, with_for_update=True
                )
                if (
                    stored is None or stored.used
                    or stored.owner_id != invitation.owner_id
                    or stored.person_id != invitation.person_id
                    or _aware(stored.expires_at) != _aware(invitation.expires_at)
                ):
                    raise InvalidBeneficiaryError({"reason": "invitation_rejected"})
                stored.used = True
                stored.status = "accepted"
            db.session.add(AccountRecord(
                account_id=account.account_id, username=account.username,
                email=account.email, owner_id=account.owner_id,
                person_id=account.person_id, role=account.role.value,
                password_hash=account.password_hash,
            ))
            if account.role is AccountRole.OWNER:
                db.session.add(OwnerCheckInRecord(
                    owner_id=account.account_id,
                    activated_at=_utc_naive(self._clock()),
                ))
            if invitation is not None:
                db.session.add(BeneficiaryRelationshipRecord(
                    owner_id=invitation.owner_id, account_id=account.account_id,
                    person_id=invitation.person_id, relationship="beneficiary",
                    accepted_at=_utc_naive(datetime.now(timezone.utc)),
                    access_scope=invitation.access_scope.value,
                ))
            db.session.commit()
        except IntegrityError as error:
            db.session.rollback()
            message = " ".join(str(part) for part in getattr(error.orig, "args", ()))
            message = f"{message} {error.orig}"
            if "username" in message or "uq_accounts_username" in message:
                raise ConflictError({"field": "username"}) from None
            if "email" in message or "uq_accounts_email" in message:
                raise ConflictError({"field": "email"}) from None
            if "owner_person" in message or "uq_accounts_owner_person" in message:
                raise InvalidBeneficiaryError({"reason": "invitation_rejected"}) from None
            raise

    def get_by_username(self, username: str) -> UserAccount | None:
        row = db.session.execute(db.select(AccountRecord).where(AccountRecord.username == username)).scalar_one_or_none()
        return _account(row) if row else None

    def search_accounts(self, query: str, exclude_account_id: str, limit: int) -> tuple[UserAccount, ...]:
        escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        rows = db.session.execute(db.select(AccountRecord).where(
            AccountRecord.username.ilike(f"%{escaped}%", escape="\\"),
            AccountRecord.account_id != exclude_account_id,
        ).order_by(AccountRecord.username).limit(limit)).scalars()
        return tuple(_account(row) for row in rows)

    def list_relationships_for_account(self, account_id: str):
        rows = db.session.execute(db.select(BeneficiaryRelationshipRecord).where(BeneficiaryRelationshipRecord.account_id == account_id)).scalars()
        return tuple(BeneficiaryRelationship(r.owner_id, r.account_id, r.person_id, r.relationship, _aware(r.accepted_at), AccessScope(r.access_scope)) for r in rows)

    def list_relationships_for_owner(self, owner_id: str):
        rows = db.session.execute(db.select(BeneficiaryRelationshipRecord).where(BeneficiaryRelationshipRecord.owner_id == owner_id)).scalars()
        return tuple(BeneficiaryRelationship(r.owner_id, r.account_id, r.person_id, r.relationship, _aware(r.accepted_at), AccessScope(r.access_scope)) for r in rows)

    def invitation_for_account(self, invitation_id: str, account_id: str, *, now, accept: bool) -> Invitation:
        row = db.session.get(InvitationRecord, invitation_id, with_for_update=True)
        if row is None or row.target_account_id != account_id or row.status != "pending" or _aware(row.expires_at) <= now:
            db.session.rollback()
            raise ValueError("invitation unavailable")
        if accept:
            db.session.add(BeneficiaryRelationshipRecord(owner_id=row.owner_id, account_id=account_id, person_id=row.person_id, relationship=row.relationship or "", accepted_at=_utc_naive(now), access_scope=row.access_scope))
        row.used = True
        row.status = "accepted" if accept else "declined"
        result = _invitation(row)
        db.session.commit()
        return result

    def update_relationship_scope(self, owner_id: str, account_id: str, scope):
        row = db.session.get(BeneficiaryRelationshipRecord, (owner_id, account_id))
        if row is None:
            raise ValueError("beneficiary relationship unavailable")
        row.access_scope = scope.value
        db.session.commit()
        return BeneficiaryRelationship(row.owner_id, row.account_id, row.person_id, row.relationship, _aware(row.accepted_at), scope)

    def get_by_account_id(self, account_id: str) -> UserAccount | None:
        row = db.session.get(AccountRecord, account_id)
        return _account(row) if row else None

    def update_password(self, account_id: str, password_hash: str) -> None:
        row = db.session.get(AccountRecord, account_id)
        if row is None:
            raise ValueError("account not found")
        row.password_hash = password_hash
        db.session.commit()

    def get_by_person_id(self, owner_id: str, person_id: str) -> UserAccount | None:
        row = db.session.execute(db.select(AccountRecord).where(
            AccountRecord.owner_id == owner_id, AccountRecord.person_id == person_id
        )).scalar_one_or_none()
        return _account(row) if row else None

    def list_for_owner(self, owner_id: str) -> tuple[UserAccount, ...]:
        rows = db.session.execute(db.select(AccountRecord).where(AccountRecord.owner_id == owner_id)).scalars()
        return tuple(_account(row) for row in rows)

    def add_invitation(self, invitation: Invitation, *, now: datetime | None = None) -> None:
        try:
            if invitation.target_account_id is not None:
                db.session.execute(db.select(AccountRecord.account_id).where(AccountRecord.account_id == invitation.owner_id).with_for_update()).first()
                now = now or datetime.now(timezone.utc)
                pending = db.session.execute(db.select(InvitationRecord.code_hash).where(
                    InvitationRecord.owner_id == invitation.owner_id,
                    InvitationRecord.target_account_id == invitation.target_account_id,
                    InvitationRecord.status == "pending",
                    InvitationRecord.expires_at > _utc_naive(now),
                ).with_for_update()).first()
                if pending:
                    db.session.rollback()
                    raise ValueError("invitation already pending")
            db.session.add(InvitationRecord(
                code_hash=invitation.code_hash, owner_id=invitation.owner_id,
                person_id=invitation.person_id, expires_at=_utc_naive(invitation.expires_at),
                used=invitation.used,
                target_account_id=invitation.target_account_id,
                relationship=invitation.relationship,
                status=invitation.status,
                access_scope=invitation.access_scope.value,
            ))
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            raise ValueError("invitation could not be stored") from None

    def list_invitations(self, owner_id: str) -> tuple[Invitation, ...]:
        rows = db.session.execute(db.select(InvitationRecord).where(InvitationRecord.owner_id == owner_id)).scalars()
        return tuple(_invitation(row) for row in rows)

    def invitations_for_account(self, account_id: str) -> tuple[Invitation, ...]:
        rows = db.session.execute(db.select(InvitationRecord).where(InvitationRecord.target_account_id == account_id).order_by(InvitationRecord.expires_at.desc())).scalars()
        return tuple(_invitation(row) for row in rows)

    def find_invitation(self, code_hash: str) -> Invitation | None:
        row = db.session.get(InvitationRecord, code_hash)
        return _invitation(row) if row else None

    def mark_invitation_used(self, invitation: Invitation) -> None:
        row = db.session.get(InvitationRecord, invitation.code_hash, with_for_update=True)
        if row is None:
            raise ValueError("invitation not found")
        row.used = True
        db.session.commit()

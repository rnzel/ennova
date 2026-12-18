# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Front End; Ranzel Jay Gobris – Back End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting authentication orchestration over a repository
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import unicodedata
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import jwt
from werkzeug.security import check_password_hash, generate_password_hash

from app.domain.accounts import (
    AccessScope,
    AccountRole,
    Invitation,
    UserAccount,
    UserRepository,
)
from app.errors import AuthenticationError, InvalidBeneficiaryError
from app.policy.lexer import POLICY_IDENT_RE, POLICY_RESERVED_WORDS

USERNAME_MIN_LENGTH = 3
USERNAME_MAX_LENGTH = 64
PASSWORD_MIN_LENGTH = 10
PASSWORD_MAX_LENGTH = 128
JWT_LIFETIME = timedelta(days=7)
MAX_OUTSTANDING_INVITATIONS = 10
LOGIN_DELAY_BASE_SECONDS = 1
LOGIN_DELAY_MAX_SECONDS = 8
_DUMMY_PASSWORD_HASH = generate_password_hash(
    "ennova-dummy-password-that-is-never-accepted"
)
_DUMMY_INVITATION_HASH = hashlib.sha256(
    b"ennova-dummy-invitation-that-is-never-accepted"
).hexdigest()
_USERNAME_RE = re.compile(r"[a-z0-9_.-]+\Z")
_EMAIL_RE = re.compile(r"[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+\Z")


def normalize_username(username: str) -> str:
    """NFKC-normalize, trim, and casefold a username."""
    if not isinstance(username, str):
        raise TypeError("username must be a string.")
    normalized = unicodedata.normalize("NFKC", username).strip().lower()
    if not USERNAME_MIN_LENGTH <= len(normalized) <= USERNAME_MAX_LENGTH:
        raise ValueError("username length is invalid.")
    if not _USERNAME_RE.fullmatch(normalized):
        raise ValueError("username contains an invalid character.")
    return normalized


def normalize_email(email: str) -> str:
    """Trim, lowercase, and validate an email address with bounded length."""
    if not isinstance(email, str):
        raise TypeError("email must be a string.")
    normalized = unicodedata.normalize("NFKC", email).strip().lower()
    if len(normalized) > 254 or not _EMAIL_RE.fullmatch(normalized):
        raise ValueError("email address is invalid.")
    local, domain = normalized.rsplit("@", 1)
    labels = domain.split(".")
    if (
        len(local) > 64
        or len(domain) > 253
        or local.startswith(".")
        or local.endswith(".")
        or ".." in local
        or any(
            not label
            or len(label) > 63
            or label.startswith("-")
            or label.endswith("-")
            for label in labels
        )
    ):
        raise ValueError("email address is invalid.")
    return normalized


def normalize_password(password: str) -> str:
    """NFKC-normalize a password while preserving intentional spaces."""
    if not isinstance(password, str):
        raise TypeError("password must be a string.")
    normalized = unicodedata.normalize("NFKC", password)
    if not PASSWORD_MIN_LENGTH <= len(normalized) <= PASSWORD_MAX_LENGTH:
        raise ValueError("password length is invalid.")
    return normalized


def normalize_person_id(person_id: str) -> str:
    """Validate a policy identifier and return its lowercase form."""
    if not isinstance(person_id, str):
        raise TypeError("person_id must be a string.")
    normalized = unicodedata.normalize("NFKC", person_id).strip().casefold()
    if not POLICY_IDENT_RE.fullmatch(normalized):
        raise ValueError("person_id must match the policy identifier pattern.")
    if normalized in POLICY_RESERVED_WORDS:
        raise ValueError("person_id is reserved by the policy language.")
    return normalized


class AuthService:
    """Register accounts, redeem invitations, and issue fail-closed JWTs."""

    def __init__(
        self,
        repository: UserRepository,
        *,
        clock: Callable[[], datetime] | None = None,
        jwt_secret: str | None = None,
        jwt_lifetime: timedelta = JWT_LIFETIME,
    ) -> None:
        """Create authentication orchestration with injectable time and secret."""
        self._repository = repository
        self._clock = clock or (lambda: datetime.now(timezone.utc))
        self._jwt_secret = (
            jwt_secret if jwt_secret is not None else os.getenv("JWT_SECRET_KEY")
        )
        self._jwt_lifetime = jwt_lifetime
        self._login_failures: dict[str, tuple[int, datetime]] = {}

    def register_owner(self, username: str, email: str, password: str) -> UserAccount:
        """Register an owner; the registration path fixes the role."""
        normalized_username = normalize_username(username)
        normalized_email = normalize_email(email)
        normalized_password = normalize_password(password)
        self._reject_username_password_match(
            normalized_username, normalized_password
        )
        account_id = secrets.token_urlsafe(24)
        account = UserAccount(
            account_id,
            normalized_username,
            normalized_email,
            account_id,
            normalized_username,
            AccountRole.OWNER,
            generate_password_hash(normalized_password),
        )
        self._repository.add_user(account)
        return account

    def create_invitation(
        self, owner_id: str, person_id: str, expires_at: datetime,
        access_scope: AccessScope = AccessScope.MENTIONED_ONLY,
    ) -> str:
        """Issue one hashed, owner-bound, expiring beneficiary invitation."""
        normalized_person_id = normalize_person_id(person_id)
        owner = self._repository.get_by_account_id(owner_id)
        if owner is None or owner.role is not AccountRole.OWNER:
            raise AuthenticationError({"reason": "owner_not_found"})
        if self._repository.get_by_person_id(owner_id, normalized_person_id):
            raise ValueError("person already registered.")
        now = self._now()
        if expires_at <= now:
            raise ValueError("expires_at must be in the future.")
        outstanding = sum(
            not invitation.used and invitation.expires_at > now
            for invitation in self._repository.list_invitations(owner_id)
        )
        if outstanding >= MAX_OUTSTANDING_INVITATIONS:
            raise ValueError("invitation limit reached.")
        code = secrets.token_urlsafe(32)
        self._repository.add_invitation(
            Invitation(
                self._hash_invitation(code),
                owner_id,
                normalized_person_id,
                expires_at,
                access_scope=access_scope,
            ), now=now
        )
        return code

    def search_accounts(self, requester: UserAccount, query: str) -> tuple[UserAccount, ...]:
        """Search accounts with a bounded, normalized partial username query."""
        if requester.role is not AccountRole.OWNER:
            raise AuthenticationError({"reason": "owner_not_found"})
        if not isinstance(query, str):
            raise ValueError("query is invalid")
        normalized = unicodedata.normalize("NFKC", query).strip().lower()
        if not 2 <= len(normalized) <= USERNAME_MAX_LENGTH or not _USERNAME_RE.fullmatch(normalized):
            raise ValueError("query is invalid")
        return self._repository.search_accounts(normalized, requester.account_id, 10)

    def username_available(self, username: str) -> bool:
        """Validate and check one normalized username without exposing its account."""
        normalized = normalize_username(username)
        return self._repository.get_by_username(normalized) is None

    def invite_existing_account(self, owner: UserAccount, target_account_id: str, relationship: str, access_scope: AccessScope = AccessScope.MENTIONED_ONLY) -> Invitation:
        """Issue a pending invitation to an existing account without creating it."""
        if owner.role is not AccountRole.OWNER or not isinstance(target_account_id, str):
            raise AuthenticationError({"reason": "owner_not_found"})
        target = self._repository.get_by_account_id(target_account_id)
        if target is None or target.account_id == owner.account_id:
            raise ValueError("account unavailable")
        if any(link.account_id == target.account_id for link in self._repository.list_relationships_for_owner(owner.account_id)):
            raise ValueError("beneficiary relationship already exists")
        if not isinstance(relationship, str):
            raise ValueError("relationship is invalid")
        normalized_relationship = unicodedata.normalize("NFKC", relationship).strip()
        if not 1 <= len(normalized_relationship) <= 64:
            raise ValueError("relationship is invalid")
        now = self._now()
        owner_invitations = self._repository.list_invitations(owner.account_id)
        for invitation in owner_invitations:
            if invitation.target_account_id == target.account_id and invitation.status == "pending" and invitation.expires_at > now:
                raise ValueError("invitation already pending")
        if sum(not item.used and item.expires_at > now for item in owner_invitations) >= MAX_OUTSTANDING_INVITATIONS:
            raise ValueError("invitation limit reached")
        person_id = "person_" + hashlib.sha256(target.account_id.encode()).hexdigest()[:24]
        code = secrets.token_urlsafe(32)
        invitation = Invitation(self._hash_invitation(code), owner.account_id, person_id, now + timedelta(days=30), target_account_id=target.account_id, relationship=normalized_relationship, access_scope=access_scope)
        self._repository.add_invitation(invitation, now=now)
        return invitation

    def respond_to_existing_invitation(self, invitation_id: str, recipient: UserAccount, *, accept: bool) -> Invitation:
        return self._repository.invitation_for_account(invitation_id, recipient.account_id, now=self._now(), accept=accept)

    def register_beneficiary(
        self,
        owner_id: str,
        invitation_code: str,
        username: str,
        email: str,
        password: str,
    ) -> UserAccount:
        """Redeem an invitation using one generic failure for all invalid cases."""
        normalized_username = normalize_username(username)
        normalized_email = normalize_email(email)
        normalized_password = normalize_password(password)
        self._reject_username_password_match(
            normalized_username, normalized_password
        )
        presented_hash = self._hash_invitation(invitation_code)
        invitations = self._repository.list_invitations(owner_id)
        matched: Invitation | None = None
        for invitation in invitations:
            if hmac.compare_digest(invitation.code_hash, presented_hash):
                matched = invitation
        hmac.compare_digest(_DUMMY_INVITATION_HASH, presented_hash)
        now = self._now()
        owner = self._repository.get_by_account_id(owner_id)
        person_id = matched.person_id if matched is not None else ""
        already_registered = bool(
            person_id
            and self._repository.get_by_person_id(owner_id, person_id)
        )
        valid = bool(
            matched is not None
            and owner is not None
            and owner.role is AccountRole.OWNER
            and not matched.used
            and matched.expires_at > now
            and not already_registered
        )
        if not valid:
            raise InvalidBeneficiaryError({"reason": "invitation_rejected"})
        account_id = secrets.token_urlsafe(24)
        account = UserAccount(
            account_id,
            normalized_username,
            normalized_email,
            owner_id,
            person_id,
            AccountRole.BENEFICIARY,
            generate_password_hash(normalized_password),
        )
        self._repository.add_user(account, matched)
        return account

    def redeem_invitation(
        self, invitation_code: str, username: str, email: str, password: str
    ) -> UserAccount:
        """Redeem an invitation using only its stored owner and person IDs."""
        normalized_username = normalize_username(username)
        normalized_email = normalize_email(email)
        normalized_password = normalize_password(password)
        self._reject_username_password_match(
            normalized_username, normalized_password
        )
        presented_hash = self._hash_invitation(invitation_code)
        matched = self._repository.find_invitation(presented_hash)
        now = self._now()
        owner_id = matched.owner_id if matched is not None else ""
        owner = self._repository.get_by_account_id(owner_id)
        person_id = matched.person_id if matched is not None else ""
        already_registered = bool(
            person_id
            and self._repository.get_by_person_id(owner_id, person_id)
        )
        password_hash = generate_password_hash(normalized_password)
        valid = bool(
            matched is not None
            and owner is not None
            and owner.role is AccountRole.OWNER
            and not matched.used
            and matched.expires_at > now
            and not already_registered
        )
        if not valid:
            raise InvalidBeneficiaryError({"reason": "invitation_rejected"})
        account_id = secrets.token_urlsafe(24)
        account = UserAccount(
            account_id,
            normalized_username,
            normalized_email,
            owner_id,
            person_id,
            AccountRole.BENEFICIARY,
            password_hash,
        )
        self._repository.add_user(account, matched)
        return account

    def login(self, username: str, password: str) -> str:
        """Authenticate with an escalating-delay, generic failure path."""
        normalized_username = normalize_username(username)
        normalized_password = normalize_password(password)
        now = self._now()
        account = self._repository.get_by_username(normalized_username)
        failures, available_at = self._login_failures.get(
            normalized_username, (0, now)
        )
        password_hash = account.password_hash if account else _DUMMY_PASSWORD_HASH
        password_matches = check_password_hash(password_hash, normalized_password)
        delayed = now < available_at
        if delayed or not password_matches or account is None:
            next_failures = failures + 1
            delay = min(
                LOGIN_DELAY_BASE_SECONDS * (2 ** (next_failures - 1)),
                LOGIN_DELAY_MAX_SECONDS,
            )
            self._login_failures[normalized_username] = (
                next_failures,
                now + timedelta(seconds=delay),
            )
            raise AuthenticationError({"reason": "login_rejected"})
        self._login_failures.pop(normalized_username, None)
        return self._issue_token(account, now)

    def change_password(
        self, account: UserAccount, current_password: str, new_password: str
    ) -> None:
        """Verify the current password and store a newly hashed password."""
        normalized_current = normalize_password(current_password)
        normalized_new = normalize_password(new_password)
        if not check_password_hash(account.password_hash, normalized_current):
            raise ValueError("current password is incorrect")
        if hmac.compare_digest(normalized_current, normalized_new):
            raise ValueError("new password must be different")
        self._reject_username_password_match(account.username, normalized_new)
        self._repository.update_password(
            account.account_id, generate_password_hash(normalized_new)
        )

    def account_from_token(self, token: str) -> UserAccount:
        """Decode a token and re-read the account identified by opaque ``sub``."""
        secret = self._require_secret()
        try:
            claims = jwt.decode(
                token,
                secret,
                algorithms=["HS256"],
                options={
                    "require": ["exp", "iat", "sub"],
                    "verify_exp": False,
                    "verify_iat": False,
                },
            )
        except (jwt.InvalidTokenError, TypeError, ValueError) as error:
            raise AuthenticationError({"reason": "token_rejected"}) from error
        account_id = claims.get("sub")
        issued_at = claims.get("iat")
        expires_at = claims.get("exp")
        now = int(self._now().timestamp())
        if (
            not isinstance(account_id, str)
            or not isinstance(issued_at, int)
            or not isinstance(expires_at, int)
            or issued_at > now
            or expires_at <= now
        ):
            raise AuthenticationError({"reason": "token_subject_missing"})
        account = self._repository.get_by_account_id(account_id)
        if account is None:
            raise AuthenticationError({"reason": "account_missing"})
        return account

    def verify_trigger(
        self, account: UserAccount, password: str, phrase: str, expected: str
    ) -> None:
        """Verify trigger credentials with the same delay state as login."""
        now = self._now()
        failures, available_at = self._login_failures.get(
            account.username, (0, now)
        )
        try:
            normalized = normalize_password(password)
            password_matches = check_password_hash(
                account.password_hash, normalized
            )
        except (TypeError, ValueError):
            password_matches = False
        phrase_matches = (
            isinstance(phrase, str)
            and hmac.compare_digest(phrase, expected)
        )
        if now < available_at or not password_matches or not phrase_matches:
            next_failures = failures + 1
            delay = min(
                LOGIN_DELAY_BASE_SECONDS * (2 ** (next_failures - 1)),
                LOGIN_DELAY_MAX_SECONDS,
            )
            self._login_failures[account.username] = (
                next_failures,
                now + timedelta(seconds=delay),
            )
            raise AuthenticationError({"reason": "trigger_rejected"})
        self._login_failures.pop(account.username, None)

    def registered_person_ids(self, owner_id: str) -> tuple[str, ...]:
        """Return casefolded registered person IDs, never beneficiary usernames."""
        legacy = (account.person_id.casefold() for account in self._repository.list_for_owner(owner_id))
        linked = (relation.person_id.casefold() for relation in self._repository.list_relationships_for_owner(owner_id))
        return tuple(sorted(set((*legacy, *linked))))

    def verified_beneficiary_person_ids(self, owner_id: str) -> tuple[str, ...]:
        """Return person IDs backed by an owner-bound beneficiary account or link."""
        repository = self._repository
        registered = {
            account.person_id.casefold()
            for account in repository.list_for_owner(owner_id)
            if account.role is AccountRole.BENEFICIARY
        }
        for relationship in repository.list_relationships_for_owner(owner_id):
            account = repository.get_by_account_id(relationship.account_id)
            if account is not None:
                registered.add(relationship.person_id.casefold())
        return tuple(sorted(registered))

    def _issue_token(self, account: UserAccount, now: datetime) -> str:
        secret = self._require_secret()
        issued_at = int(now.timestamp())
        payload = {
            "sub": account.account_id,
            "role": account.role.value,
            "owner_id": account.owner_id,
            "iat": issued_at,
            "exp": int((now + self._jwt_lifetime).timestamp()),
        }
        return jwt.encode(payload, secret, algorithm="HS256")

    def _require_secret(self) -> str:
        if not isinstance(self._jwt_secret, str) or len(
            self._jwt_secret.encode("utf-8")
        ) < 32:
            raise AuthenticationError({"reason": "jwt_secret_invalid"})
        return self._jwt_secret

    def _now(self) -> datetime:
        now = self._clock()
        if not isinstance(now, datetime) or now.tzinfo is None:
            raise TypeError("clock must return an aware datetime.")
        return now

    @staticmethod
    def _hash_invitation(code: str) -> str:
        if not isinstance(code, str):
            code = ""
        return hashlib.sha256(code.encode("utf-8")).hexdigest()

    @staticmethod
    def _reject_username_password_match(
        username: str, password: str
    ) -> None:
        if hmac.compare_digest(username, password.casefold()):
            raise ValueError("password must not equal username.")

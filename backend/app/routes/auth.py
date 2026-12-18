# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Front End; Ranzel Jay Gobris – Back End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting HTTP authentication routes
from __future__ import annotations

from datetime import datetime

from flask import Blueprint, current_app, jsonify, request

from app.domain.accounts import AccessScope, AccountRole
from app.routes.common import bearer_required, current_account, json_body, limiter

auth_bp = Blueprint("auth", __name__)


def _required_strings(body, *fields):
    """Reject missing or non-string registration values as a client error."""
    if any(not isinstance(body.get(field), str) for field in fields):
        raise ValueError("required string field missing")


def _account_payload(account):
    return {
        "account_id": account.account_id,
        "username": account.username,
        "email": account.email,
        "owner_id": account.owner_id,
        "person_id": account.person_id,
        "role": account.role.value,
    }


@auth_bp.get("/auth/me")
@bearer_required()
def current_user():
    return jsonify(_account_payload(current_account())), 200


@auth_bp.post("/auth/change-password")
@limiter.limit("5 per minute")
@bearer_required()
def change_password():
    body = json_body()
    _required_strings(body, "current_password", "new_password")
    current_app.extensions["auth_service"].change_password(
        current_account(), body["current_password"], body["new_password"]
    )
    return jsonify({"status": "password_changed"}), 200


@auth_bp.post("/auth/register-owner")
@limiter.limit("3 per hour")
def register_owner():
    body = json_body()
    _required_strings(body, "username", "email", "password")
    account = current_app.extensions["auth_service"].register_owner(
        body["username"], body["email"], body["password"]
    )
    return jsonify(_account_payload(account)), 201


@auth_bp.get("/auth/username-availability")
@limiter.limit("20 per minute")
def username_availability():
    available = current_app.extensions["auth_service"].username_available(
        request.args.get("username", "")
    )
    return jsonify({"available": available}), 200


@auth_bp.post("/auth/login")
@limiter.limit("5 per minute")
def login():
    body = json_body()
    token = current_app.extensions["auth_service"].login(
        body["username"], body["password"]
    )
    return jsonify({"access_token": token, "token_type": "Bearer"}), 200


@auth_bp.post("/auth/register-beneficiary")
@limiter.limit("3 per hour")
def register_beneficiary():
    body = json_body()
    _required_strings(body, "invitation_code", "username", "email", "password")
    account = current_app.extensions["auth_service"].redeem_invitation(
        body["invitation_code"], body["username"], body["email"], body["password"]
    )
    return jsonify(_account_payload(account)), 201


@auth_bp.post("/invitations")
@bearer_required(AccountRole.OWNER)
def create_invitation():
    account = current_account()
    service = current_app.extensions["auth_service"]
    if current_app.extensions["api_state"].is_triggered(account.owner_id):
        raise PermissionError("operation unavailable")
    body = json_body()
    expires_at = datetime.fromisoformat(body["expires_at"].replace("Z", "+00:00"))
    try:
        access_scope = AccessScope(body.get("access_scope", AccessScope.MENTIONED_ONLY.value))
    except (TypeError, ValueError):
        raise ValueError("access_scope is invalid") from None
    code = service.create_invitation(
        account.owner_id, body["person_id"], expires_at, access_scope
    )
    return jsonify(
        {
            "invitation_code": code,
            "person_id": body["person_id"].casefold(),
            "expires_at": expires_at.isoformat(),
            "access_scope": access_scope.value,
        }
    ), 201


@auth_bp.get("/accounts/search")
@bearer_required(AccountRole.OWNER)
@limiter.limit("10 per minute", key_func=lambda: current_account().account_id)
def search_accounts():
    query = current_app.extensions["auth_service"].search_accounts(current_account(), request.args.get("q", ""))
    return jsonify({"results": [{"account_id": a.account_id, "username": a.username, "display_name": a.username} for a in query]}), 200


@auth_bp.post("/invitations/existing")
@bearer_required(AccountRole.OWNER)
@limiter.limit("10 per minute", key_func=lambda: current_account().account_id)
def invite_existing_account():
    owner = current_account()
    if current_app.extensions["api_state"].is_triggered(owner.owner_id):
        raise PermissionError("operation unavailable")
    body = json_body()
    _required_strings(body, "account_id", "relationship")
    try:
        access_scope = AccessScope(body.get("access_scope", AccessScope.MENTIONED_ONLY.value))
    except (TypeError, ValueError):
        raise ValueError("access_scope is invalid") from None
    invitation = current_app.extensions["auth_service"].invite_existing_account(owner, body["account_id"], body["relationship"], access_scope)
    target = current_app.extensions["auth_service"]._repository.get_by_account_id(invitation.target_account_id)
    return jsonify({"invitation_id": invitation.code_hash, "username": target.username, "person_id": invitation.person_id, "relationship": invitation.relationship, "access_scope": invitation.access_scope.value, "status": invitation.status, "expires_at": invitation.expires_at.isoformat()}), 201


@auth_bp.get("/invitations/incoming")
@bearer_required()
def incoming_invitations():
    recipient = current_account()
    service = current_app.extensions["auth_service"]
    repository = service._repository
    # Incoming invitations are sourced from authenticated owners; the repository exposes the bounded invitation index.
    rows = repository.invitations_for_account(recipient.account_id)
    results = []
    for item in rows:
        owner = repository.get_by_account_id(item.owner_id)
        status = "expired" if item.status == "pending" and item.expires_at <= service._now() else item.status
        results.append({"invitation_id": item.code_hash, "owner_username": owner.username if owner else "", "relationship": item.relationship, "access_scope": item.access_scope.value, "status": status, "expires_at": item.expires_at.isoformat()})
    return jsonify({"results": results}), 200


@auth_bp.get("/invitations/outgoing")
@bearer_required(AccountRole.OWNER)
def outgoing_invitations():
    owner = current_account()
    service = current_app.extensions["auth_service"]
    results = []
    for item in service._repository.list_invitations(owner.account_id):
        if item.target_account_id is None:
            continue
        recipient = service._repository.get_by_account_id(item.target_account_id)
        status = "expired" if item.status == "pending" and item.expires_at <= service._now() else item.status
        results.append({"invitation_id": item.code_hash, "username": recipient.username if recipient else "", "person_id": item.person_id, "relationship": item.relationship, "access_scope": item.access_scope.value, "status": status, "expires_at": item.expires_at.isoformat()})
    return jsonify({"results": results}), 200


@auth_bp.get("/beneficiary/relationships")
@bearer_required()
def beneficiary_relationships():
    account = current_account()
    service = current_app.extensions["auth_service"]
    results = []
    for link in service._repository.list_relationships_for_account(account.account_id):
        owner = service._repository.get_by_account_id(link.owner_id)
        results.append({"owner_id": link.owner_id, "owner_username": owner.username if owner else "", "person_id": link.person_id, "relationship": link.relationship, "access_scope": link.access_scope.value})
    return jsonify({"results": results}), 200


@auth_bp.get("/auth/beneficiaries")
@bearer_required(AccountRole.OWNER)
def owner_beneficiaries():
    """Return only beneficiary identities already verified for this owner."""
    owner = current_account()
    auth_service = current_app.extensions["auth_service"]
    repository = auth_service._repository
    verified_ids = set(auth_service.verified_beneficiary_person_ids(owner.account_id))
    recipients = {}
    for account in repository.list_for_owner(owner.account_id):
        if account.role is AccountRole.BENEFICIARY and account.person_id.casefold() in verified_ids:
            recipients[account.person_id.casefold()] = {
                "recipient_id": account.person_id,
                "account_id": account.account_id,
                "username": account.username,
                "relationship": None,
            }
    for relationship in repository.list_relationships_for_owner(owner.account_id):
        account = repository.get_by_account_id(relationship.account_id)
        if (account is not None
                and relationship.person_id.casefold() in verified_ids):
            recipients[relationship.person_id.casefold()] = {
                "recipient_id": relationship.person_id,
                "account_id": account.account_id,
                "username": account.username,
                "relationship": relationship.relationship,
                "access_scope": relationship.access_scope.value,
            }
    for relationship in repository.list_relationships_for_owner(owner.account_id):
        payload = recipients.get(relationship.person_id.casefold())
        if payload is not None:
            payload["access_scope"] = relationship.access_scope.value
    results = sorted(recipients.values(), key=lambda item: (item["username"], item["recipient_id"]))
    return jsonify({"results": results}), 200


@auth_bp.put("/beneficiaries/<account_id>/access-scope")
@bearer_required(AccountRole.OWNER)
def update_beneficiary_access_scope(account_id):
    owner = current_account()
    if current_app.extensions["api_state"].is_triggered(owner.owner_id):
        raise PermissionError("operation unavailable")
    body = json_body()
    try:
        scope = AccessScope(body.get("access_scope"))
    except (TypeError, ValueError):
        raise ValueError("access_scope is invalid") from None
    relationship = current_app.extensions["auth_service"]._repository.update_relationship_scope(owner.account_id, account_id, scope)
    return jsonify({"account_id": relationship.account_id, "person_id": relationship.person_id, "access_scope": relationship.access_scope.value}), 200


@auth_bp.post("/invitations/<invitation_id>/<action>")
@bearer_required()
def respond_existing_invitation(invitation_id, action):
    if action not in {"accept", "decline"}:
        raise ValueError("invitation action is invalid")
    if action == "accept":
        service = current_app.extensions["auth_service"]
        addressed = service._repository.find_invitation(invitation_id)
        if addressed is None or addressed.target_account_id != current_account().account_id:
            raise ValueError("invitation unavailable")
        if current_app.extensions["api_state"].is_triggered(addressed.owner_id):
            raise PermissionError("operation unavailable")
    invitation = current_app.extensions["auth_service"].respond_to_existing_invitation(invitation_id, current_account(), accept=action == "accept")
    return jsonify({"invitation_id": invitation.code_hash, "status": invitation.status, "access_scope": invitation.access_scope.value}), 200

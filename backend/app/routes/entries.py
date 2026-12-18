# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Front End; Ranzel Jay Gobris – Back End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting HTTP entry routes
from __future__ import annotations

import re
from datetime import date

from flask import Blueprint, abort, current_app, jsonify

from app.ai.model_summaries import store_derived_summary
from app.domain.accounts import AccountRole
from app.domain.diary import LetterEntry
from app.errors import ConflictError, LETTER_OF_WISHES_DISCLAIMER, TamperDetected
from app.routes.common import bearer_required, current_account, json_body

entries_bp = Blueprint("entries", __name__)
_ENTRY_ID_RE = re.compile(r"[a-z0-9][a-z0-9_.-]{0,63}\Z")
MAX_ENTRY_LENGTH = 10_000


def _entry_payload(record):
    original_content = record.entry.original_content
    preview = " ".join(original_content.split())
    if len(preview) > 240:
        preview = f"{preview[:237].rstrip()}..."
    payload = {
        "entry_id": record.entry.entry_id,
        "kind": record.entry.kind,
        "created_at": record.entry.created_at.isoformat(),
        "topics": list(record.topics),
        "preview": preview,
    }
    payload["title"] = record.entry.title or record.entry.entry_id
    if isinstance(record.entry, LetterEntry):
        payload.update({
            "title": record.entry.title,
            "recipient": record.entry.recipient,
            "recipient_id": record.entry.recipient,
            "release_date": record.entry.release_date.isoformat(),
            "scheduled_release_date": record.entry.release_date.isoformat(),
            "letter_status": record.entry.status,
            "disclaimer": LETTER_OF_WISHES_DISCLAIMER,
        })
    return payload


def _entry_detail_payload(record):
    payload = _entry_payload(record)
    payload["content"] = record.entry.original_content
    payload["digest"] = record.chain_entry.digest
    payload["names"] = list(record.names)
    payload["mentioned_account_ids"] = list(record.mentioned_account_ids)
    return payload


def _writing_result_payload(result):
    return {
        "writing_mode": result.mode,
        "processed_content": result.content,
        "derived_version_id": result.version_id,
        "review_id": result.review_id,
        "pending": result.pending,
        "suggestions": list(result.suggestions),
    }


@entries_bp.post("/entries/<entry_id>/writing-mode")
@bearer_required(AccountRole.OWNER)
def retry_writing_mode(entry_id):
    account = current_account()
    if current_app.extensions["api_state"].is_triggered(account.owner_id):
        raise PermissionError("operation unavailable")
    body = json_body()
    mode = body.get("writing_mode")
    if mode not in ("light_fix", "review"):
        raise ValueError("Only Light Fix and Review processing can be retried.")
    service = current_app.extensions["diary_service"]
    if service.get_entry(account.owner_id, entry_id) is None:
        abort(404)
    result = current_app.extensions["writing_service"].process(account.owner_id, entry_id, mode)
    return jsonify(_writing_result_payload(result)), 200


@entries_bp.post("/writing-mode-preview")
@bearer_required(AccountRole.OWNER)
def preview_writing_mode():
    account = current_account()
    if current_app.extensions["api_state"].is_triggered(account.owner_id):
        raise PermissionError("operation unavailable")
    body = json_body()
    content = body.get("content")
    if not isinstance(content, str) or not content.strip() or len(content) > MAX_ENTRY_LENGTH:
        raise ValueError("entry content is invalid")
    mode = body.get("writing_mode", "light_fix")
    if mode not in ("light_fix", "review"):
        raise ValueError("writing_mode is invalid")
    result = current_app.extensions["writing_service"].preview(content, mode)
    return jsonify(_writing_result_payload(result)), 200


@entries_bp.post("/entries")
@bearer_required(AccountRole.OWNER)
def create_entry():
    account = current_account()
    state = current_app.extensions["api_state"]
    if state.is_triggered(account.owner_id):
        raise PermissionError("operation unavailable")
    body = json_body()
    mode_value = body.get("writing_mode", "verbatim")
    if not isinstance(mode_value, str):
        raise ValueError("writing_mode is invalid.")
    if mode_value not in ("verbatim", "light_fix", "review"):
        raise ValueError("writing_mode is invalid.")
    confirmed_fix = body.get("processed_content")
    if confirmed_fix is not None and (
        mode_value not in ("light_fix", "review") or not isinstance(confirmed_fix, str)
        or not confirmed_fix.strip() or len(confirmed_fix) > 10_000
    ):
        raise ValueError("processed_content is only valid for a confirmed AI writing suggestion.")
    mentioned = body.get("mentioned_account_ids", [])
    if (not isinstance(mentioned, list) or any(not isinstance(item, str) or not item for item in mentioned)
            or len(set(mentioned)) != len(mentioned)):
        raise ValueError("mentioned_account_ids is invalid.")
    if account.account_id in mentioned:
        raise ValueError("The owner cannot be mentioned as another account.")
    account_repository = current_app.extensions["auth_service"]._repository
    registered_beneficiary_ids = {
        beneficiary.account_id
        for beneficiary in account_repository.list_for_owner(account.owner_id)
        if beneficiary.role is AccountRole.BENEFICIARY
    }
    registered_beneficiary_ids.update(
        relationship.account_id
        for relationship in account_repository.list_relationships_for_owner(account.owner_id)
    )
    if any(item not in registered_beneficiary_ids for item in mentioned):
        raise ValueError("Mentioned accounts must be registered beneficiaries of this owner.")
    entry_id = body["entry_id"]
    if not isinstance(entry_id, str) or not _ENTRY_ID_RE.fullmatch(entry_id):
        raise ValueError("entry_id is invalid.")
    content = body["content"]
    if not isinstance(content, str) or not content or len(content) > MAX_ENTRY_LENGTH:
        raise ValueError("entry content is invalid.")
    clock = current_app.extensions["clock"]
    service = current_app.extensions["diary_service"]
    title = body.get("title")
    if title is not None and (not isinstance(title, str) or not title.strip()):
        raise ValueError("entry title is invalid.")
    try:
        if body.get("kind") == "letter":
            if body.get("confirmed") is not True:
                raise ValueError("Letter confirmation is required before saving.")
            recipient_id = body.get("recipient_id", body.get("recipient"))
            if not isinstance(recipient_id, str) or not recipient_id.strip():
                raise ValueError("recipient_id must be a verified beneficiary ID.")
            recipient_id = recipient_id.strip().casefold()
            auth_service = current_app.extensions["auth_service"]
            if recipient_id not in auth_service.verified_beneficiary_person_ids(account.owner_id):
                raise ValueError("recipient_id must identify a verified beneficiary of this owner.")
            release_date_raw = body.get("scheduled_release_date", body.get("release_date"))
            if not isinstance(release_date_raw, str):
                raise ValueError("scheduled_release_date must be an ISO date string.")
            release_date = date.fromisoformat(release_date_raw)
            record = service.add_letter_entry(
                account.owner_id,
                entry_id,
                content,
                body["title"],
                recipient_id,
                clock(),
                release_date=release_date,
                mentioned_account_ids=tuple(mentioned),
            )
        elif body.get("kind") == "diary":
            record = service.add_diary_entry(
                account.owner_id, entry_id, content, clock(),
                mentioned_account_ids=tuple(mentioned),
                title=title,
            )
        else:
            raise ValueError("kind is invalid.")
    except ValueError as error:
        if "already exists" in str(error):
            raise ConflictError() from error
        raise
    try:
        store_derived_summary(
            record,
            current_app.extensions["summarizer"],
            current_app.extensions["summary_store"],
        )
    except Exception:
        pass
    if confirmed_fix is not None:
        processed = current_app.extensions["writing_service"].save_processed_content(account.owner_id, entry_id, mode_value, confirmed_fix)
    else:
        processed = current_app.extensions["writing_service"].process(account.owner_id, entry_id, mode_value)
    payload = _entry_payload(record)
    payload.update(_writing_result_payload(processed))
    payload["mentioned_account_ids"] = list(record.mentioned_account_ids)
    return jsonify(payload), 201


@entries_bp.get("/writing-reviews/<review_id>")
@bearer_required(AccountRole.OWNER)
def get_writing_review(review_id):
    review = current_app.extensions["pending_review_repository"].get(current_account().owner_id, review_id)
    if review is None:
        abort(404)
    return jsonify({key: (value.isoformat() if hasattr(value, "isoformat") else value)
                    for key, value in review.items() if key != "owner_id"}), 200


@entries_bp.post("/writing-reviews/<review_id>/accept")
@bearer_required(AccountRole.OWNER)
def accept_writing_review(review_id):
    owner_id = current_account().owner_id
    repository = current_app.extensions["pending_review_repository"]
    review = repository.get(owner_id, review_id)
    if review is None:
        abort(404)
    saved = repository.accept(owner_id, review_id, approved_content=review["content"],
                              now=current_app.extensions["clock"]())
    version = current_app.extensions["derived_version_repository"].get(owner_id, saved["accepted_version_id"])
    return jsonify({"review_id": review_id, "status": saved["status"],
                    "derived_version_id": saved["accepted_version_id"],
                    "content": version["version"].text}), 200


@entries_bp.post("/writing-reviews/<review_id>/reject")
@bearer_required(AccountRole.OWNER)
def reject_writing_review(review_id):
    owner_id = current_account().owner_id
    if current_app.extensions["pending_review_repository"].get(owner_id, review_id) is None:
        abort(404)
    review = current_app.extensions["pending_review_repository"].reject(
        owner_id, review_id, now=current_app.extensions["clock"]())
    return jsonify({"review_id": review_id, "status": review["status"]}), 200


@entries_bp.get("/entries/<entry_id>/derived-versions")
@bearer_required(AccountRole.OWNER)
def list_derived_versions(entry_id):
    owner_id = current_account().owner_id
    if current_app.extensions["diary_service"].get_entry(owner_id, entry_id) is None:
        abort(404)
    rows = current_app.extensions["derived_version_repository"].list_for_entry(owner_id, entry_id)
    return jsonify({"versions": [{"version_id": row["version_id"], "created_at": row["created_at"].isoformat(),
        "mode": row["version"].mode_name, "content": row["version"].text} for row in rows]}), 200


@entries_bp.get("/entries")
@bearer_required(AccountRole.OWNER)
def list_entries():
    account = current_account()
    records = current_app.extensions["diary_service"].list_entries(account.owner_id)
    return jsonify({"entries": [_entry_payload(record) for record in records]}), 200


@entries_bp.get("/entries/<entry_id>")
@bearer_required(AccountRole.OWNER)
def get_entry(entry_id):
    account = current_account()
    service = current_app.extensions["diary_service"]
    record = service.get_entry(account.owner_id, entry_id)
    if record is None:
        abort(404)
    if not service.verify(account.owner_id):
        raise TamperDetected({"reason": "hash-chain verification failed"})
    payload = _entry_detail_payload(record)
    versions = current_app.extensions["derived_version_repository"].list_for_entry(account.owner_id, entry_id)
    processed_version = next((row for row in reversed(versions) if row["version"].mode_name in ("light_fix", "review")), None)
    if processed_version is not None:
        payload.update({"writing_mode": processed_version["version"].mode_name, "processed_content": processed_version["version"].text,
                        "derived_version_id": processed_version["version_id"]})
    return jsonify(payload), 200

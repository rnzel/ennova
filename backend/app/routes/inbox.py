# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Front End; Ranzel Jay Gobris – Back End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting authenticated Inbox routes
from __future__ import annotations

from flask import Blueprint, abort, current_app, jsonify

from app.domain.accounts import UserAccount
from app.errors import LETTER_OF_WISHES_DISCLAIMER
from app.routes.common import bearer_required, current_account

inbox_bp = Blueprint("inbox", __name__)


def _summary_payload(item):
    return {
        "owner_id": item.owner_id,
        "entry_id": item.entry_id,
        "title": item.title,
        "sender_name": item.sender_name,
        "release_date": item.release_date.isoformat(),
        "read": item.read,
        "kind": "letter_of_wishes",
        "disclaimer": LETTER_OF_WISHES_DISCLAIMER,
    }


@inbox_bp.get("/inbox/letters")
@bearer_required()
def list_released_letters():
    """List only released letters authorized for the authenticated account."""
    account: UserAccount = current_account()
    letters = current_app.extensions["released_letter_service"].list_for_account(account)
    return jsonify({
        "letters": [_summary_payload(letter) for letter in letters],
        "unread_count": sum(not letter.read for letter in letters),
    }), 200


@inbox_bp.get("/inbox/letters/<owner_id>/<entry_id>")
@bearer_required()
def get_released_letter(owner_id, entry_id):
    """Return original wording after rechecking the recipient and current policy."""
    letter = current_app.extensions["released_letter_service"].get_for_account(
        current_account(), owner_id, entry_id
    )
    if letter is None:
        abort(404)
    payload = _summary_payload(letter.summary)
    payload["content"] = letter.content
    return jsonify(payload), 200


@inbox_bp.post("/inbox/letters/<owner_id>/<entry_id>/read")
@bearer_required()
def mark_released_letter_read(owner_id, entry_id):
    """Mark a released letter read without accepting recipient identity from the client."""
    marked = current_app.extensions["released_letter_service"].mark_read(
        current_account(), owner_id, entry_id
    )
    if not marked:
        abort(404)
    return jsonify({"status": "read"}), 200


__all__ = ["inbox_bp"]

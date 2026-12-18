# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Back End; Roldan Jr. Bazares – Front End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting authenticated in-app notification routes
from __future__ import annotations

from flask import Blueprint, abort, current_app, jsonify

from app.routes.common import bearer_required, current_account

notifications_bp = Blueprint("notifications", __name__)


@notifications_bp.get("/notifications")
@bearer_required()
def list_notifications():
    """List only notifications addressed to the authenticated account."""
    return jsonify(
        current_app.extensions["dead_man_switch_service"].list_notifications(
            current_account().account_id
        )
    ), 200


@notifications_bp.post("/notifications/<notification_id>/read")
@bearer_required()
def mark_notification_read(notification_id):
    """Mark one recipient-owned notification as read."""
    marked = current_app.extensions["dead_man_switch_service"].mark_notification_read(
        current_account().account_id, notification_id
    )
    if not marked:
        abort(404)
    return jsonify({"status": "read"}), 200

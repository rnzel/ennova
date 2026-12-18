# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Back End; Roldan Jr. Bazares – Front End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting HTTP boundary for inactivity and trustee reports
from __future__ import annotations

from flask import Blueprint, current_app, jsonify

from app.domain.accounts import AccountRole
from app.routes.common import bearer_required, current_account, json_body, limiter

dead_man_switch_bp = Blueprint("dead_man_switch", __name__)


@dead_man_switch_bp.get("/dead-man-switch/status")
@bearer_required(AccountRole.OWNER)
def owner_status():
    return jsonify(current_app.extensions["dead_man_switch_service"].status(
        current_account().account_id
    )), 200


@dead_man_switch_bp.post("/dead-man-switch/check-in")
@bearer_required(AccountRole.OWNER)
@limiter.limit("10 per hour", key_func=lambda: current_account().account_id)
def check_in():
    account = current_account()
    checked_in_at = current_app.extensions["dead_man_switch_service"].check_in(
        account.account_id
    )
    return jsonify({"status": "active", "last_check_in_at": checked_in_at.isoformat()}), 200


@dead_man_switch_bp.put("/dead-man-switch/trustee")
@bearer_required(AccountRole.OWNER)
@limiter.limit("10 per hour", key_func=lambda: current_account().account_id)
def assign_trustee():
    body = json_body()
    trustee_account_id = body.get("account_id")
    if not isinstance(trustee_account_id, str) or not trustee_account_id:
        raise ValueError("A registered Trustee account is required.")
    service = current_app.extensions["dead_man_switch_service"]
    service.assign_trustee(current_account().account_id, trustee_account_id)
    return jsonify(service.status(current_account().account_id)), 200


@dead_man_switch_bp.get("/trustee/assignments")
@bearer_required()
def trustee_assignments():
    return jsonify({
        "assignments": current_app.extensions["dead_man_switch_service"].trustee_assignments(
            current_account().account_id
        )
    }), 200


@dead_man_switch_bp.get("/trustee/owners/<owner_id>/status")
@bearer_required()
def trustee_owner_status(owner_id):
    account_id = current_account().account_id
    assignments = current_app.extensions["dead_man_switch_service"].trustee_assignments(
        account_id
    )
    if not any(item["owner_id"] == owner_id for item in assignments):
        raise PermissionError("Only the assigned Trustee can view this status.")
    return jsonify(next(item for item in assignments if item["owner_id"] == owner_id)), 200


@dead_man_switch_bp.post("/trustee/owners/<owner_id>/reports")
@bearer_required()
@limiter.limit("10 per hour", key_func=lambda: current_account().account_id)
def submit_trustee_report(owner_id):
    body = json_body()
    response_type = body.get("response_type")
    if not isinstance(response_type, str):
        raise ValueError("A Trustee response type is required.")
    details = body.get("details")
    if details is not None and not isinstance(details, str):
        raise ValueError("Report details must be text.")
    report = current_app.extensions["dead_man_switch_service"].submit_report(
        current_account().account_id, owner_id, response_type, details
    )
    return jsonify(report), 201


@dead_man_switch_bp.post("/dead-man-switch/reports/<report_id>/resolve")
@bearer_required(AccountRole.OWNER)
@limiter.limit("10 per hour", key_func=lambda: current_account().account_id)
def resolve_trustee_report(report_id):
    body = json_body()
    resolution = body.get("resolution")
    report = current_app.extensions["dead_man_switch_service"].resolve_report(
        current_account().account_id, report_id, resolution
    )
    return jsonify(report), 200



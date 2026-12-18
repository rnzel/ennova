# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Back End; Roldan Jr. Bazares – Front End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting API and controlled-clock tests
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app import create_app
from app.extensions import db
from app.infrastructure.sql_user_repository import SQLAlchemyUserRepository
from app.models.application_persistence import (
    InAppNotificationRecord,
    InactivityEventRecord,
    OwnerCheckInRecord,
    TrusteeReportRecord,
)


class Clock:
    def __init__(self):
        self.value = datetime(2040, 4, 30, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.value

    def advance(self, **kwargs):
        self.value += timedelta(**kwargs)


@pytest.fixture
def configured_app():
    clock = Clock()
    app = create_app(
        clock=clock,
        user_repository=SQLAlchemyUserRepository(),
        config_overrides={
            "TESTING": True,
            "JWT_SECRET_KEY": "t" * 32,
            "SQLALCHEMY_DATABASE_URI": "sqlite://",
        },
    )
    with app.app_context():
        db.create_all()
    yield app, clock
    with app.app_context():
        db.session.remove()
        db.drop_all()


def register_owner(client, username):
    response = client.post(
        "/auth/register-owner",
        json={
            "username": username,
            "email": f"{username}@example.com",
            "password": "owner-password-123",
        },
    )
    assert response.status_code == 201
    account = response.get_json()
    login = client.post(
        "/auth/login",
        json={"username": username, "password": "owner-password-123"},
    )
    assert login.status_code == 200
    return account, login.get_json()["access_token"]


def register_beneficiary(client, owner_token, owner_id, clock, username):
    invitation = client.post(
        "/invitations",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={
            "person_id": username,
            "expires_at": (clock() + timedelta(days=30)).isoformat(),
        },
    )
    assert invitation.status_code == 201
    response = client.post(
        "/auth/register-beneficiary",
        json={
            "invitation_code": invitation.get_json()["invitation_code"],
            "username": username,
            "email": f"{username}@example.com",
            "password": "beneficiary-password-123",
        },
    )
    assert response.status_code == 201
    login = client.post(
        "/auth/login",
        json={"username": username, "password": "beneficiary-password-123"},
    )
    assert login.status_code == 200
    return response.get_json(), login.get_json()["access_token"]


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def refresh_token(app, clock, account_id):
    with app.app_context():
        auth_service = app.extensions["auth_service"]
        account = auth_service._repository.get_by_account_id(account_id)
        return auth_service._issue_token(account, clock())


def setup_switch(client, clock, owner_name="owner"):
    owner, owner_token = register_owner(client, owner_name)
    trustee, trustee_token = register_beneficiary(
        client, owner_token, owner["account_id"], clock, f"{owner_name}_trustee"
    )
    assigned = client.put(
        "/dead-man-switch/trustee",
        headers=auth(owner_token),
        json={"account_id": trustee["account_id"]},
    )
    assert assigned.status_code == 200
    return owner, owner_token, trustee, trustee_token


def test_trustee_can_list_assigned_owner_status(configured_app):
    app, clock = configured_app
    client = app.test_client()
    owner, _, _, trustee_token = setup_switch(client, clock)

    response = client.get("/trustee/assignments", headers=auth(trustee_token))

    assert response.status_code == 200
    assert response.get_json()["assignments"] == [
        {
            "owner_id": owner["account_id"],
            "owner_username": "owner",
            "status": "active",
            "last_check_in_at": None,
            "next_deadline_at": (clock() + timedelta(days=7)).isoformat(),
            "report": None,
        }
    ]


def test_exact_seven_day_threshold_notifies_both_once(configured_app):
    app, clock = configured_app
    client = app.test_client()
    owner, owner_token, trustee, _ = setup_switch(client, clock)
    service = app.extensions["dead_man_switch_service"]

    clock.advance(days=6, hours=23)
    with app.app_context():
        assert service.process_due_inactivity()["events_created"] == 0

    clock.advance(hours=1)
    with app.app_context():
        first = service.process_due_inactivity()
        second = service.process_due_inactivity()
        events = db.session.execute(db.select(InactivityEventRecord)).scalars().all()
        notifications = db.session.execute(
            db.select(InAppNotificationRecord)
        ).scalars().all()

    assert first["events_created"] == 1
    assert first["notifications_created"] == 2
    assert second["events_created"] == 0
    assert second["notifications_created"] == 0
    assert len(events) == 1
    assert events[0].threshold_at.replace(tzinfo=timezone.utc) == clock()
    assert {notice.recipient_account_id for notice in notifications} == {
        owner["account_id"],
        trustee["account_id"],
    }
    assert {notice.notification_type for notice in notifications} == {
        "owner_inactivity", "trustee_inactivity",
    }
    with app.app_context():
        assert app.extensions["api_state"].is_triggered(owner["account_id"]) is False


def test_notifications_are_recipient_scoped_and_can_be_marked_read(configured_app):
    app, clock = configured_app
    client = app.test_client()
    owner, owner_token, trustee, trustee_token = setup_switch(client, clock)
    clock.advance(days=7)
    with app.app_context():
        app.extensions["dead_man_switch_service"].process_due_inactivity()
    owner_token = refresh_token(app, clock, owner["account_id"])
    trustee_token = refresh_token(app, clock, trustee["account_id"])

    owner_feed = client.get("/notifications", headers=auth(owner_token))
    trustee_feed = client.get("/notifications", headers=auth(trustee_token))

    assert client.get("/notifications").status_code == 401
    assert owner_feed.status_code == trustee_feed.status_code == 200
    owner_payload = owner_feed.get_json()
    trustee_payload = trustee_feed.get_json()
    assert owner_payload["unread_count"] == 1
    assert trustee_payload["unread_count"] == 1
    assert [item["notification_type"] for item in owner_payload["notifications"]] == [
        "owner_inactivity"
    ]
    assert [item["notification_type"] for item in trustee_payload["notifications"]] == [
        "trustee_inactivity"
    ]
    assert "diary" not in owner_payload["notifications"][0]["body"].lower()

    notification_id = owner_payload["notifications"][0]["notification_id"]
    assert client.post(
        f"/notifications/{notification_id}/read",
        headers=auth(trustee_token),
    ).status_code == 404
    assert client.post(
        f"/notifications/{notification_id}/read",
        headers=auth(owner_token),
    ).get_json() == {"status": "read"}
    assert client.get("/notifications", headers=auth(owner_token)).get_json()[
        "unread_count"
    ] == 0
    assert client.get("/notifications", headers=auth(trustee_token)).get_json()[
        "unread_count"
    ] == 1


def test_trustee_reports_are_pending_until_owner_resolves(configured_app):
    app, clock = configured_app
    client = app.test_client()
    owner, owner_token, trustee, trustee_token = setup_switch(client, clock)
    clock.advance(days=7)
    with app.app_context():
        app.extensions["dead_man_switch_service"].process_due_inactivity()
    owner_token = refresh_token(app, clock, owner["account_id"])
    trustee_token = refresh_token(app, clock, trustee["account_id"])

    safe_report = client.post(
        f"/trustee/owners/{owner['account_id']}/reports",
        headers=auth(trustee_token),
        json={"response_type": "owner_safe"},
    )
    unable_report = client.post(
        f"/trustee/owners/{owner['account_id']}/reports",
        headers=auth(trustee_token),
        json={
            "response_type": "unable_to_contact",
            "details": "I could not reach the Owner.",
        },
    )
    assert safe_report.status_code == 201
    assert unable_report.status_code == 201
    assert safe_report.get_json()["status"] == "received"
    assert unable_report.get_json()["status"] == "received"

    report_response = client.post(
        f"/trustee/owners/{owner['account_id']}/reports",
        headers=auth(trustee_token),
        json={
            "response_type": "death_confirmation",
            "details": "I contacted the family and believe the Owner has died.",
        },
    )
    assert report_response.status_code == 201
    report = report_response.get_json()
    assert report["status"] == "pending"
    assert report["trustee_account_id"] == trustee["account_id"]
    assert report["owner_id"] == owner["account_id"]
    assert report["submitted_at"]
    duplicate = client.post(
        f"/trustee/owners/{owner['account_id']}/reports",
        headers=auth(trustee_token),
        json={
            "response_type": "death_confirmation",
            "details": "Duplicate report.",
        },
    )
    assert duplicate.status_code == 409

    checked_in = client.post(
        "/dead-man-switch/check-in", headers=auth(owner_token)
    )
    assert checked_in.status_code == 200
    assert checked_in.get_json()["last_check_in_at"] == clock().isoformat()
    trustee_notifications = client.get(
        "/notifications", headers=auth(trustee_token)
    ).get_json()["notifications"]
    assert any(
        item["notification_type"] == "trustee_owner_recovered"
        for item in trustee_notifications
    )
    with app.app_context():
        persisted = db.session.get(TrusteeReportRecord, report["report_id"])
        state = app.extensions["api_state"]
        check_in = db.session.get(OwnerCheckInRecord, owner["account_id"])
    assert persisted.status == "pending"
    assert check_in.last_check_in_at.replace(tzinfo=timezone.utc) == clock()
    assert state.is_triggered(owner["account_id"]) is False

    resolution = client.post(
        f"/dead-man-switch/reports/{report['report_id']}/resolve",
        headers=auth(owner_token),
        json={"resolution": "I have returned and confirmed that I am safe."},
    )
    assert resolution.status_code == 200
    assert resolution.get_json()["status"] == "resolved"
    assert resolution.get_json()["resolved_by"] == owner["account_id"]
    with app.app_context():
        assert app.extensions["api_state"].is_triggered(owner["account_id"]) is False


def test_unassigned_user_cannot_report_and_death_trigger_stays_owner_only(
    configured_app,
):
    app, clock = configured_app
    client = app.test_client()
    owner, owner_token, trustee, trustee_token = setup_switch(client, clock)
    outsider, outsider_token = register_beneficiary(
        client, owner_token, owner["account_id"], clock, "outsider"
    )
    unauthorized_checkin = client.post(
        "/dead-man-switch/check-in", headers=auth(outsider_token)
    )
    assert unauthorized_checkin.status_code == 403
    clock.advance(days=7)
    with app.app_context():
        app.extensions["dead_man_switch_service"].process_due_inactivity()
    owner_token = refresh_token(app, clock, owner["account_id"])
    trustee_token = refresh_token(app, clock, trustee["account_id"])
    outsider_token = refresh_token(app, clock, outsider["account_id"])

    denied = client.post(
        f"/trustee/owners/{owner['account_id']}/reports",
        headers=auth(outsider_token),
        json={"response_type": "owner_safe"},
    )
    assert denied.status_code == 403
    diary_access = client.get("/entries", headers=auth(trustee_token))
    assert diary_access.status_code == 403

    report_response = client.post(
        f"/trustee/owners/{owner['account_id']}/reports",
        headers=auth(trustee_token),
        json={
            "response_type": "death_confirmation",
            "details": "A report, not verified proof.",
        },
    )
    assert report_response.status_code == 201
    assert report_response.get_json()["status"] == "pending"
    assert client.post(
        "/death-trigger",
        headers=auth(trustee_token),
        json={
            "password": "beneficiary-password-123",
            "confirmation": "I CONFIRM DEATH TRIGGER",
        },
    ).status_code == 403
    with app.app_context():
        assert app.extensions["api_state"].is_triggered(owner["account_id"]) is False

    activated = client.post(
        "/death-trigger",
        headers=auth(owner_token),
        json={
            "password": "owner-password-123",
            "confirmation": "I CONFIRM DEATH TRIGGER",
        },
    )
    assert activated.status_code == 200
    assert activated.get_json()["policy_frozen"] is True
    frozen = client.put(
        "/policy",
        headers=auth(owner_token),
        json={"source": "default writing mode: verbatim"},
    )
    assert frozen.status_code == 400
    assert frozen.get_json()["code"] == "policy_frozen"
    with app.app_context():
        report = db.session.get(
            TrusteeReportRecord, report_response.get_json()["report_id"]
        )
    assert report.status == "triggered"

    assert outsider["role"] == "beneficiary"

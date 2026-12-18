# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Back End; Roldan Jr. Bazares – Front End; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Infrastructure adapter for transactional check-in and report state
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import and_, exists, or_, select, update
from sqlalchemy.exc import IntegrityError

from app.domain.accounts import AccountRole
from app.errors import ConflictError
from app.extensions import db
from app.models.account_persistence import AccountRecord
from app.models.application_persistence import (
    AuditEventRecord,
    InAppNotificationRecord,
    InactivityEventRecord,
    OwnerCheckInRecord,
    OwnerLifecycleRecord,
    TrusteeAssignmentRecord,
    TrusteeReportRecord,
)

INACTIVITY_THRESHOLD = timedelta(days=7)
RESPONSE_TYPES = {"owner_safe", "unable_to_contact", "death_confirmation"}


def _utc_naive(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise ValueError("The server clock must return a timezone-aware timestamp.")
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def _aware(value: datetime | None) -> datetime | None:
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=timezone.utc)


class DeadManSwitchService:
    """Persist check-ins, inactivity events, Trustee reports, and in-app notices."""

    def __init__(self, clock, *, persist_reports=True) -> None:
        self._clock = clock
        self._persist_reports = persist_reports

    def _now(self) -> datetime:
        value = self._clock()
        if not isinstance(value, datetime) or value.tzinfo is None:
            raise ValueError("The server clock must return a timezone-aware timestamp.")
        return value.astimezone(timezone.utc)

    def status(self, owner_id: str) -> dict:
        now = self._now()
        check_in = db.session.get(OwnerCheckInRecord, owner_id)
        if check_in is None:
            raise ValueError("Owner check-in state is unavailable.")
        assignment = db.session.get(TrusteeAssignmentRecord, owner_id)
        lifecycle = db.session.get(OwnerLifecycleRecord, owner_id)
        last_check_in = _aware(check_in.last_check_in_at)
        baseline = last_check_in or _aware(check_in.activated_at)
        deadline = baseline + INACTIVITY_THRESHOLD
        if lifecycle is not None:
            label = "legacy_mode"
        elif last_check_in is None and now < deadline:
            label = "active"
        elif now < deadline:
            label = "active"
        else:
            label = "check_in_overdue"
        reports = tuple(db.session.execute(
            select(TrusteeReportRecord)
            .where(TrusteeReportRecord.owner_id == owner_id)
            .order_by(TrusteeReportRecord.submitted_at.desc())
            .limit(10)
        ).scalars())
        pending = next((report for report in reports if report.status == "pending"), None)
        if pending is not None and label != "legacy_mode":
            label = "report_pending"
        latest_event = db.session.execute(
            select(InactivityEventRecord)
            .where(
                InactivityEventRecord.owner_id == owner_id,
                InactivityEventRecord.baseline_at == _utc_naive(baseline),
            )
            .order_by(InactivityEventRecord.notified_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        if latest_event is not None and label == "check_in_overdue":
            label = "trustee_notified"
        if assignment is None:
            trustee_name = None
        else:
            trustee = db.session.get(AccountRecord, assignment.trustee_account_id)
            trustee_name = trustee.username if trustee else None
        return {
            "status": label,
            "last_check_in_at": last_check_in.isoformat() if last_check_in else None,
            "activation_at": _aware(check_in.activated_at).isoformat(),
            "next_deadline_at": deadline.isoformat(),
            "threshold_days": INACTIVITY_THRESHOLD.days,
            "trustee_account_id": assignment.trustee_account_id if assignment else None,
            "trustee_username": trustee_name,
            "death_triggered_at": _aware(lifecycle.death_triggered_at).isoformat()
            if lifecycle
            else None,
            "pending_report": self._report_payload(pending) if pending else None,
            "reports": [self._report_payload(report) for report in reports],
        }

    def assign_trustee(self, owner_id: str, trustee_account_id: str) -> None:
        now = self._now()
        try:
            db.session.execute(
                select(AccountRecord.account_id)
                .where(AccountRecord.account_id == owner_id)
                .with_for_update()
            ).scalar_one()
            if db.session.get(OwnerLifecycleRecord, owner_id) is not None:
                raise PermissionError("Trustee assignment is frozen.")
            trustee = db.session.get(AccountRecord, trustee_account_id)
            if (
                trustee is None
                or trustee.role == AccountRole.OWNER.value
                or trustee_account_id == owner_id
            ):
                raise ValueError("A registered non-owner account is required.")
            assignment = db.session.get(TrusteeAssignmentRecord, owner_id)
            if assignment is None:
                assignment = TrusteeAssignmentRecord(
                    owner_id=owner_id,
                    trustee_account_id=trustee_account_id,
                    assigned_at=_utc_naive(now),
                )
                db.session.add(assignment)
            else:
                assignment.trustee_account_id = trustee_account_id
                assignment.assigned_at = _utc_naive(now)
            db.session.add(
                AuditEventRecord(
                    actor_id=owner_id,
                    owner_id=owner_id,
                    action="trustee_assignment",
                    status="accepted",
                    resource_id=trustee_account_id,
                    created_at=_utc_naive(now),
                )
            )
            db.session.commit()
        except Exception:
            db.session.rollback()
            raise

    def check_in(self, owner_id: str) -> datetime:
        now = self._now()
        try:
            db.session.execute(
                select(AccountRecord.account_id)
                .where(AccountRecord.account_id == owner_id)
                .with_for_update()
            ).scalar_one()
            if db.session.get(OwnerLifecycleRecord, owner_id) is not None:
                raise PermissionError("Check-in is unavailable after Legacy Mode begins.")
            if db.session.get(TrusteeAssignmentRecord, owner_id) is None:
                raise ConflictError({"reason": "trustee_assignment_required"})
            row = db.session.get(OwnerCheckInRecord, owner_id, with_for_update=True)
            if row is None:
                row = OwnerCheckInRecord(
                    owner_id=owner_id, activated_at=_utc_naive(now)
                )
                db.session.add(row)
            row.last_check_in_at = _utc_naive(now)
            active_events = db.session.execute(
                select(InactivityEventRecord).where(
                    InactivityEventRecord.owner_id == owner_id,
                    InactivityEventRecord.recovered_at.is_(None),
                ).with_for_update()
            ).scalars().all()
            assignment = db.session.get(TrusteeAssignmentRecord, owner_id)
            db.session.execute(
                update(InactivityEventRecord)
                .where(
                    InactivityEventRecord.owner_id == owner_id,
                    InactivityEventRecord.recovered_at.is_(None),
                )
                .values(recovered_at=_utc_naive(now))
            )
            if assignment is not None:
                for event in active_events:
                    db.session.add(
                        InAppNotificationRecord(
                            notification_id=uuid4().hex,
                            event_id=event.event_id,
                            owner_id=owner_id,
                            recipient_account_id=assignment.trustee_account_id,
                            notification_type="trustee_owner_recovered",
                            created_at=_utc_naive(now),
                        )
                    )
            db.session.add(
                AuditEventRecord(
                    actor_id=owner_id,
                    owner_id=owner_id,
                    action="owner_check_in",
                    status="accepted",
                    created_at=_utc_naive(now),
                )
            )
            db.session.commit()
        except Exception:
            db.session.rollback()
            raise
        return now

    def trustee_assignments(self, trustee_account_id: str) -> list[dict]:
        assignments = db.session.execute(
            select(TrusteeAssignmentRecord).where(
                TrusteeAssignmentRecord.trustee_account_id == trustee_account_id
            )
        ).scalars()
        results = []
        for assignment in assignments:
            owner = db.session.get(AccountRecord, assignment.owner_id)
            if owner is None:
                continue
            check_in = db.session.get(OwnerCheckInRecord, assignment.owner_id)
            baseline = (
                _aware(check_in.last_check_in_at) or _aware(check_in.activated_at)
                if check_in
                else None
            )
            latest_report = db.session.execute(
                select(TrusteeReportRecord)
                .where(TrusteeReportRecord.owner_id == assignment.owner_id)
                .order_by(TrusteeReportRecord.submitted_at.desc())
                .limit(1)
            ).scalar_one_or_none()
            latest_event = (
                db.session.execute(
                    select(InactivityEventRecord)
                    .where(
                        InactivityEventRecord.owner_id == assignment.owner_id,
                        InactivityEventRecord.baseline_at == _utc_naive(baseline),
                    )
                    .limit(1)
                ).scalar_one_or_none()
                if baseline is not None
                else None
            )
            now = self._now()
            lifecycle = db.session.get(OwnerLifecycleRecord, assignment.owner_id)
            results.append(
                {
                    "owner_id": assignment.owner_id,
                    "owner_username": owner.username,
                    "status": (
                        "legacy_mode"
                        if lifecycle
                        else "report_pending"
                        if latest_report is not None
                        and latest_report.status == "pending"
                        else "check_in_overdue"
                        if baseline is not None
                        and now >= baseline + INACTIVITY_THRESHOLD
                        and latest_event is None
                        else "trustee_notified"
                        if baseline is not None
                        and now >= baseline + INACTIVITY_THRESHOLD
                        else "active"
                    ),
                    "last_check_in_at": (
                        _aware(check_in.last_check_in_at).isoformat()
                        if check_in and check_in.last_check_in_at
                        else None
                    ),
                    "next_deadline_at": (
                        (baseline + INACTIVITY_THRESHOLD).isoformat()
                        if baseline
                        else None
                    ),
                    "report": self._report_payload(latest_report)
                    if latest_report
                    else None,
                }
            )
        return results

    def submit_report(
        self,
        trustee_account_id: str,
        owner_id: str,
        response_type: str,
        details: str | None,
    ) -> dict:
        if response_type not in RESPONSE_TYPES:
            raise ValueError("Unsupported trustee response.")
        if response_type == "death_confirmation" and (
            not isinstance(details, str) or not details.strip()
        ):
            raise ValueError("Death confirmation details are required.")
        if details is not None and (not isinstance(details, str) or len(details) > 2000):
            raise ValueError("Report details must be 2000 characters or fewer.")
        now = self._now()
        try:
            assignment = db.session.get(
                TrusteeAssignmentRecord, owner_id, with_for_update=True
            )
            if (
                assignment is None
                or assignment.trustee_account_id != trustee_account_id
            ):
                raise PermissionError("Only the assigned Trustee can submit a report.")
            event = db.session.execute(
                select(InactivityEventRecord)
                .where(
                    InactivityEventRecord.owner_id == owner_id,
                    InactivityEventRecord.recovered_at.is_(None),
                )
                .order_by(InactivityEventRecord.notified_at.desc())
                .limit(1)
                .with_for_update()
            ).scalar_one_or_none()
            if event is None:
                raise ConflictError({"reason": "no_active_inactivity_event"})
            if db.session.get(OwnerLifecycleRecord, owner_id) is not None:
                raise ConflictError({"reason": "legacy_mode_active"})
            pending_death_report = db.session.execute(
                select(TrusteeReportRecord.report_id).where(
                    TrusteeReportRecord.event_id == event.event_id,
                    TrusteeReportRecord.status == "pending",
                    TrusteeReportRecord.response_type == "death_confirmation",
                )
            ).scalar_one_or_none()
            if pending_death_report is not None:
                raise ConflictError({"reason": "death_report_pending"})
            existing = db.session.execute(
                select(TrusteeReportRecord).where(
                    TrusteeReportRecord.event_id == event.event_id,
                    TrusteeReportRecord.response_type == response_type,
                )
            ).scalar_one_or_none()
            if existing is not None:
                raise ConflictError({"reason": "response_already_submitted"})
            report = TrusteeReportRecord(
                report_id=uuid4().hex,
                event_id=event.event_id,
                active_death_event_id=(
                    event.event_id if response_type == "death_confirmation" else None
                ),
                owner_id=owner_id,
                trustee_account_id=trustee_account_id,
                response_type=response_type,
                details=details.strip() if details else None,
                submitted_at=_utc_naive(now),
                status="pending" if response_type == "death_confirmation" else "received",
            )
            db.session.add(report)
            db.session.add(
                AuditEventRecord(
                    actor_id=trustee_account_id,
                    owner_id=owner_id,
                    action="trustee_report",
                    status=report.status,
                    resource_id=report.report_id,
                    created_at=_utc_naive(now),
                )
            )
            db.session.commit()
            return self._report_payload(report)
        except IntegrityError as error:
            db.session.rollback()
            raise ConflictError({"reason": "response_already_submitted"}) from error
        except Exception:
            db.session.rollback()
            raise

    def resolve_report(
        self, owner_id: str, report_id: str, resolution: str
    ) -> dict:
        if not isinstance(resolution, str) or not resolution.strip() or len(resolution) > 2000:
            raise ValueError("A resolution of 1 to 2000 characters is required.")
        now = self._now()
        try:
            db.session.execute(
                select(AccountRecord.account_id)
                .where(AccountRecord.account_id == owner_id)
                .with_for_update()
            ).scalar_one()
            report = db.session.get(TrusteeReportRecord, report_id, with_for_update=True)
            if report is None or report.owner_id != owner_id or report.status != "pending":
                raise ConflictError({"reason": "pending_report_unavailable"})
            report.status = "resolved"
            report.active_death_event_id = None
            report.resolved_at = _utc_naive(now)
            report.resolved_by = owner_id
            report.resolution = resolution.strip()
            db.session.add(
                AuditEventRecord(
                    actor_id=owner_id,
                    owner_id=owner_id,
                    action="trustee_report_resolution",
                    status="resolved",
                    resource_id=report.report_id,
                    created_at=_utc_naive(now),
                )
            )
            db.session.commit()
            return self._report_payload(report)
        except Exception:
            db.session.rollback()
            raise

    def process_due_inactivity(self) -> dict:
        now = self._now()
        cutoff = _utc_naive(now - INACTIVITY_THRESHOLD)
        due_rows = db.session.execute(
            select(OwnerCheckInRecord.owner_id).join(
                AccountRecord, AccountRecord.account_id == OwnerCheckInRecord.owner_id
            ).where(
                AccountRecord.role == AccountRole.OWNER.value,
                or_(
                    OwnerCheckInRecord.last_check_in_at <= cutoff,
                    and_(
                        OwnerCheckInRecord.last_check_in_at.is_(None),
                        OwnerCheckInRecord.activated_at <= cutoff,
                    ),
                ),
                exists(
                    select(TrusteeAssignmentRecord.owner_id).where(
                        TrusteeAssignmentRecord.owner_id == OwnerCheckInRecord.owner_id
                    )
                ),
                ~exists(
                    select(OwnerLifecycleRecord.owner_id).where(
                        OwnerLifecycleRecord.owner_id == OwnerCheckInRecord.owner_id
                    )
                ),
            )
        ).scalars().all()
        created = 0
        notifications_created = 0
        for owner_id in due_rows:
            try:
                db.session.execute(
                    select(AccountRecord.account_id)
                    .where(AccountRecord.account_id == owner_id)
                    .with_for_update()
                ).scalar_one()
                row = db.session.get(OwnerCheckInRecord, owner_id, with_for_update=True)
                assignment = db.session.get(TrusteeAssignmentRecord, owner_id)
                if row is None or assignment is None:
                    db.session.rollback()
                    continue
                baseline_value = row.last_check_in_at or row.activated_at
                if _aware(baseline_value) + INACTIVITY_THRESHOLD > now:
                    db.session.rollback()
                    continue
                duplicate = db.session.execute(
                    select(InactivityEventRecord.event_id).where(
                        InactivityEventRecord.owner_id == owner_id,
                        InactivityEventRecord.baseline_at == baseline_value,
                    )
                ).scalar_one_or_none()
                if duplicate:
                    db.session.rollback()
                    continue
                if db.session.get(OwnerLifecycleRecord, owner_id) is not None:
                    db.session.rollback()
                    continue
                event_id = uuid4().hex
                event = InactivityEventRecord(
                    event_id=event_id,
                    owner_id=owner_id,
                    baseline_at=baseline_value,
                    threshold_at=_utc_naive(_aware(baseline_value) + INACTIVITY_THRESHOLD),
                    notified_at=_utc_naive(now),
                )
                db.session.add(event)
                db.session.flush()
                for recipient_id, kind in (
                    (owner_id, "owner_inactivity"),
                    (assignment.trustee_account_id, "trustee_inactivity"),
                ):
                    db.session.add(
                        InAppNotificationRecord(
                            notification_id=uuid4().hex,
                            event_id=event_id,
                            owner_id=owner_id,
                            recipient_account_id=recipient_id,
                            notification_type=kind,
                            created_at=_utc_naive(now),
                        )
                    )
                db.session.commit()
                created += 1
                notifications_created += 2
            except IntegrityError:
                db.session.rollback()
            except Exception:
                db.session.rollback()
                raise
        return {
            "events_created": created,
            "notifications_created": notifications_created,
        }

    def list_notifications(self, recipient_account_id: str) -> dict:
        """Return recent notifications and an unread count for the signed-in account."""
        notifications = db.session.execute(
            select(InAppNotificationRecord)
            .where(InAppNotificationRecord.recipient_account_id == recipient_account_id)
            .order_by(
                InAppNotificationRecord.created_at.desc(),
                InAppNotificationRecord.notification_id.desc(),
            )
            .limit(100)
        ).scalars().all()
        unread_count = db.session.execute(
            select(db.func.count())
            .select_from(InAppNotificationRecord)
            .where(
                InAppNotificationRecord.recipient_account_id == recipient_account_id,
                InAppNotificationRecord.read_at.is_(None),
            )
        ).scalar_one()
        return {
            "notifications": [
                self._notification_payload(item) for item in notifications
            ],
            "unread_count": unread_count,
        }

    def mark_notification_read(
        self, recipient_account_id: str, notification_id: str
    ) -> bool:
        """Mark one notification read only when it belongs to the signed-in account."""
        notification = db.session.get(InAppNotificationRecord, notification_id)
        if notification is None or notification.recipient_account_id != recipient_account_id:
            return False
        if notification.read_at is None:
            notification.read_at = _utc_naive(self._now())
            db.session.commit()
        return True

    @staticmethod
    def _notification_payload(notification: InAppNotificationRecord) -> dict:
        notification_text = {
            "owner_inactivity": (
                "Check-in overdue",
                "Your seven-day check-in period has passed. Review your Dead Man’s Switch status.",
                "/settings",
            ),
            "trustee_inactivity": (
                "Owner check-in overdue",
                "The Owner’s seven-day check-in period has passed. Review the assigned status.",
                "/trustee",
            ),
            "trustee_owner_recovered": (
                "Owner checked in",
                "The Owner has checked in. Review the assigned status.",
                "/trustee",
            ),
        }
        title, body, destination = notification_text[notification.notification_type]
        return {
            "notification_id": notification.notification_id,
            "notification_type": notification.notification_type,
            "title": title,
            "body": body,
            "owner_id": notification.owner_id,
            "destination": destination,
            "created_at": _aware(notification.created_at).isoformat(),
            "read_at": _aware(notification.read_at).isoformat()
            if notification.read_at
            else None,
        }

    def mark_reports_triggered(self, owner_id: str, at: datetime) -> None:
        if not self._persist_reports:
            return
        reports = db.session.execute(
            select(TrusteeReportRecord).where(
                TrusteeReportRecord.owner_id == owner_id,
                TrusteeReportRecord.status == "pending",
            )
        ).scalars()
        for report in reports:
            report.status = "triggered"
            report.active_death_event_id = None
            report.resolved_at = _utc_naive(at)
            report.resolved_by = owner_id
        db.session.commit()

    @staticmethod
    def _report_payload(report) -> dict:
        if report is None:
            return {}
        return {
            "report_id": report.report_id,
            "event_id": report.event_id,
            "owner_id": report.owner_id,
            "trustee_account_id": report.trustee_account_id,
            "response_type": report.response_type,
            "details": report.details,
            "submitted_at": _aware(report.submitted_at).isoformat(),
            "status": report.status,
            "resolved_at": _aware(report.resolved_at).isoformat()
            if report.resolved_at
            else None,
            "resolution": report.resolution,
            "resolved_by": report.resolved_by,
        }

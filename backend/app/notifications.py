from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
import smtplib
import ssl

from sqlalchemy import select

from app.audit import record_audit
from app.core.config import settings
from app.db.session import SessionLocal
from app.models import Control, Finding, FindingAction, NotificationDelivery, Risk, RiskMilestone, SystemSetting, User


def _send_email(recipient: str, subject: str, body: str) -> None:
    message = EmailMessage()
    message["From"] = settings.smtp_sender
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=settings.smtp_timeout_seconds) as smtp:
        smtp.ehlo()
        if settings.smtp_starttls:
            smtp.starttls(context=ssl.create_default_context())
            smtp.ehlo()
        if settings.smtp_username:
            smtp.login(settings.smtp_username, settings.smtp_password)
        smtp.send_message(message)


def send_due_reminders() -> dict[str, int | bool]:
    with SessionLocal() as db:
        enabled = db.get(SystemSetting, "email_reminders_enabled")
        if enabled is None or enabled.value.lower() != "true":
            return {"enabled": False, "sent": 0, "failed": 0, "skipped": 0}
        if not settings.smtp_host.strip() or not settings.smtp_sender.strip():
            raise RuntimeError("Email reminders are enabled but SMTP_HOST or SMTP_SENDER is missing")

        days_setting = db.get(SystemSetting, "reminder_days")
        reminder_days = min(30, max(1, int(days_setting.value))) if days_setting else 7
        today = date.today()
        cutoff = today + timedelta(days=reminder_days)
        users = db.scalars(select(User).where(User.is_active.is_(True))).all()
        controls = db.scalars(select(Control).where(Control.due_date.is_not(None), Control.due_date <= cutoff)).all()
        findings = db.scalars(select(Finding).where(Finding.due_date.is_not(None), Finding.due_date <= cutoff)).all()
        actions = db.scalars(select(FindingAction).where(FindingAction.due_date.is_not(None), FindingAction.due_date <= cutoff, FindingAction.status != "Complete")).all()
        milestones = db.scalars(select(RiskMilestone).where(RiskMilestone.due_date.is_not(None), RiskMilestone.due_date <= cutoff, RiskMilestone.status != "Complete")).all()
        risks = db.scalars(select(Risk).where(Risk.reassessment_date.is_not(None), Risk.reassessment_date <= cutoff, Risk.status != "Closed")).all()
        tasks_by_user: dict[int, list[tuple[str, str, date, str]]] = {}

        def add_task(user_id: int, reference: str, title: str, due_date: date, kind: str):
            tasks_by_user.setdefault(user_id, []).append((reference, title, due_date, kind))

        users_by_name = {user.full_name.strip().casefold(): user for user in users}
        users_by_email = {user.email.casefold(): user for user in users}
        for control in controls:
            if control.assessment_status != "Assessed" and control.review_status != "Pending Review":
                assigned_people = {person.id: person for person in control.performers if person.is_active}
                owner = db.get(User, control.owner_user_id) if control.owner_user_id else users_by_name.get(control.owner.strip().casefold())
                if owner and owner.is_active:
                    assigned_people[owner.id] = owner
                if control.due_date:
                    for person in assigned_people.values():
                        add_task(person.id, control.reference, control.title, control.due_date, "Control assessment")
            if control.review_status == "Pending Review":
                reviewer = users_by_email.get(control.reviewer_email.casefold())
                if reviewer and control.due_date:
                    add_task(reviewer.id, control.reference, control.title, control.due_date, "Control review")

        for finding in findings:
            if finding.status not in ("Remediated", "Closed") and finding.review_status != "Pending Review":
                assigned_users = [assignment.user for assignment in finding.assignments if assignment.user and assignment.user.is_active]
                if not assigned_users:
                    owner = users_by_name.get(finding.owner.strip().casefold())
                    assigned_users = [owner] if owner else []
                for owner in assigned_users:
                    if finding.due_date:
                        add_task(owner.id, finding.reference, finding.title, finding.due_date, "Finding remediation")
            if finding.review_status == "Pending Review":
                reviewer = users_by_email.get(finding.reviewer_email.casefold())
                if reviewer and finding.due_date:
                    add_task(reviewer.id, finding.reference, finding.title, finding.due_date, "Finding review")

        findings_by_id = {finding.id: finding for finding in db.scalars(select(Finding)).all()}
        for action in actions:
            if action.owner_user_id and action.owner_user_id in {user.id for user in users}:
                finding = findings_by_id.get(action.finding_id)
                if finding:
                    add_task(action.owner_user_id, finding.reference, action.title, action.due_date, "Finding action")
        for milestone in milestones:
            if milestone.owner_user_id and milestone.due_date:
                add_task(milestone.owner_user_id, f"RISK-{milestone.risk_id:03d}", milestone.title, milestone.due_date, "Risk treatment milestone")
        for risk in risks:
            if risk.owner_user_id and risk.reassessment_date:
                add_task(risk.owner_user_id, f"RISK-{risk.id:03d}", risk.title, risk.reassessment_date, "Risk reassessment")

        sent = failed = skipped = 0
        for user_id, tasks in tasks_by_user.items():
            delivery = db.scalar(select(NotificationDelivery).where(NotificationDelivery.user_id == user_id, NotificationDelivery.delivery_date == today))
            if delivery is not None and delivery.status == "Sent":
                skipped += 1
                continue
            user = db.get(User, user_id)
            if user is None or not user.is_active:
                continue
            if delivery is None:
                delivery = NotificationDelivery(user_id=user_id, delivery_date=today, status="Pending")
                db.add(delivery)
                db.commit()
                db.refresh(delivery)

            rows = []
            for reference, title, due_date, kind in sorted(tasks, key=lambda task: task[2]):
                urgency = "OVERDUE" if due_date < today else "Due today" if due_date == today else "Due soon"
                rows.append(f"- {reference}: {title} ({kind}) — {urgency}; due {due_date.isoformat()}")
            body = "Khula Control Point reminder\n\nYour assigned GRC work needs attention:\n\n" + "\n".join(rows) + "\n\nSign in to Khula Control Point to review your task queue."
            try:
                _send_email(user.email, f"Khula Control Point: {len(tasks)} item(s) need attention", body)
            except Exception as exc:
                delivery.status = "Failed"
                delivery.last_error = str(exc)[:1000]
                db.commit()
                failed += 1
            else:
                delivery.status = "Sent"
                delivery.last_error = ""
                delivery.sent_at = datetime.now(timezone.utc)
                record_audit(db, None, "email_reminder_sent", "notification", delivery.id, f"Daily reminder sent to {user.email}")
                db.commit()
                sent += 1

        return {"enabled": True, "sent": sent, "failed": failed, "skipped": skipped}

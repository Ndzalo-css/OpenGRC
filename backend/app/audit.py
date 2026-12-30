from app.models import AuditLog, User


def record_audit(db, user: User | None, action: str, entity: str, entity_id: int | str = "", details: str = ""):
    db.add(AuditLog(
        organization_id=user.organization_id if user else None,
        user_id=user.id if user else None,
        actor_email=user.email if user else "system",
        action=action,
        entity=entity,
        entity_id=str(entity_id),
        details=details[:1000],
    ))

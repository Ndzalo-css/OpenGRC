from datetime import datetime, timezone

from app.models import User


def access_grant_effect(user: User, permission: str, *, department_id: int | None = None, entity_type: str | None = None, entity_id: int | None = None) -> str | None:
    """Return an explicit matching allow/deny; deny wins over allow."""
    now = datetime.now(timezone.utc)
    matches = []
    for grant in user.access_grants:
        if grant.organization_id != user.organization_id or grant.permission != permission:
            continue
        if grant.expires_at is not None and grant.expires_at <= now:
            continue
        if grant.scope_type == "organization":
            matches.append(grant.effect)
        elif grant.scope_type == "department" and department_id == grant.department_id:
            matches.append(grant.effect)
        elif grant.scope_type == "record" and entity_type == grant.entity_type and entity_id == grant.entity_id:
            matches.append(grant.effect)
    if "deny" in matches:
        return "deny"
    return "allow" if "allow" in matches else None


def has_explicit_access(user: User, permission: str, **scope) -> bool:
    return access_grant_effect(user, permission, **scope) == "allow"

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.core.security import current_user, require_roles
from app.db.session import get_db
from app.models import Control, Department, Evidence, Finding, Risk, User, UserAccessGrant
from app.roles import GRC_MANAGER, SUPER_ADMIN
from app.schemas import AccessGrantCreate

router = APIRouter()
ADMINS = (SUPER_ADMIN, GRC_MANAGER)
RECORD_MODELS = {"risk": Risk, "control": Control, "finding": Finding, "evidence": Evidence}


def grant_dict(grant: UserAccessGrant):
    return {
        "id": grant.id, "organization_id": grant.organization_id, "user_id": grant.user_id,
        "user_name": grant.user.full_name, "permission": grant.permission, "scope_type": grant.scope_type,
        "department_id": grant.department_id, "entity_type": grant.entity_type, "entity_id": grant.entity_id,
        "effect": grant.effect, "reason": grant.reason, "expires_at": grant.expires_at,
        "granted_by_user_id": grant.granted_by_user_id, "created_at": grant.created_at,
    }


@router.get("/api/access-grants", tags=["Access Management"])
def list_access_grants(db: Session = Depends(get_db), actor: User = Depends(require_roles(*ADMINS))):
    grants = db.scalars(select(UserAccessGrant).where(UserAccessGrant.organization_id == actor.organization_id).order_by(UserAccessGrant.created_at.desc(), UserAccessGrant.id.desc())).all()
    return [grant_dict(grant) for grant in grants]


@router.post("/api/access-grants", status_code=201, tags=["Access Management"])
def create_access_grant(data: AccessGrantCreate, db: Session = Depends(get_db), actor: User = Depends(require_roles(*ADMINS))):
    target = db.get(User, data.user_id)
    if target is None or target.organization_id != actor.organization_id:
        raise HTTPException(404, "User not found in this organisation")
    if data.expires_at is not None and data.expires_at <= datetime.now(timezone.utc):
        raise HTTPException(422, "Access expiry must be in the future")
    if data.department_id is not None:
        department = db.get(Department, data.department_id)
        if department is None or department.organization_id != actor.organization_id or not department.is_active:
            raise HTTPException(422, "Choose an active department in this organisation")
    if data.scope_type == "record":
        if data.permission != "report.read" and data.permission.split(".", 1)[0] != data.entity_type:
            raise HTTPException(422, "The record type must match the permission resource")
        model = RECORD_MODELS[data.entity_type]
        record = db.get(model, data.entity_id)
        if record is None or record.organization_id != actor.organization_id:
            raise HTTPException(404, "Record not found in this organisation")
    grant = UserAccessGrant(**data.model_dump(), organization_id=actor.organization_id, granted_by_user_id=actor.id)
    db.add(grant)
    db.flush()
    record_audit(db, actor, "grant_access", "access_grant", grant.id, f"{grant.effect} {grant.permission} for {target.email} ({grant.scope_type})")
    db.commit()
    db.refresh(grant)
    return grant_dict(grant)


@router.delete("/api/access-grants/{grant_id}", status_code=204, tags=["Access Management"])
def delete_access_grant(grant_id: int, db: Session = Depends(get_db), actor: User = Depends(require_roles(*ADMINS))):
    grant = db.get(UserAccessGrant, grant_id)
    if grant is None or grant.organization_id != actor.organization_id:
        raise HTTPException(404, "Access grant not found")
    record_audit(db, actor, "revoke_access", "access_grant", grant.id, f"Revoked {grant.permission} for user {grant.user_id}")
    db.delete(grant)
    db.commit()

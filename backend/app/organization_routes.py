from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.core.security import current_user, require_roles
from app.db.session import get_db
from app.models import Organization, User
from app.roles import GRC_MANAGER, SUPER_ADMIN
from app.schemas import OrganizationOut, OrganizationUpdate

router = APIRouter()


@router.get("/api/organization", response_model=OrganizationOut, tags=["Organisation"])
def get_organization(db: Session = Depends(get_db), user: User = Depends(current_user)):
    organization = db.get(Organization, user.organization_id)
    if organization is None or not organization.is_active:
        raise HTTPException(404, "Organisation not found")
    return organization


@router.put("/api/organization", response_model=OrganizationOut, tags=["Organisation"])
def update_organization(data: OrganizationUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(SUPER_ADMIN, GRC_MANAGER))):
    organization = db.get(Organization, user.organization_id)
    if organization is None or not organization.is_active:
        raise HTTPException(404, "Organisation not found")
    for key, value in data.model_dump().items():
        setattr(organization, key, value)
    try:
        record_audit(db, user, "update", "organization", organization.id, f"Updated organisation {organization.code}")
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "An organisation with this code already exists") from exc
    db.refresh(organization)
    return organization

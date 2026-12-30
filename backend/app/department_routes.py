from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.core.security import current_user, require_roles
from app.db.session import get_db
from app.models import Control, Department, Evidence, Finding, FindingAction, Risk, User
from app.roles import DEPARTMENT_MANAGER, GRC_MANAGER, SUPER_ADMIN
from app.schemas import DepartmentCreate

router = APIRouter()
GLOBAL_ROLES = (SUPER_ADMIN, GRC_MANAGER)


def department_out(department: Department, db: Session):
    return {
        "id": department.id,
        "organization_id": department.organization_id,
        "name": department.name,
        "code": department.code,
        "description": department.description,
        "manager_user_id": department.manager_user_id,
        "manager_name": next((member.full_name for member in department.users if member.id == department.manager_user_id), None),
        "members": [{"id": member.id, "full_name": member.full_name, "email": member.email} for member in sorted(department.users, key=lambda item: item.full_name.casefold())],
        "is_active": department.is_active,
        "member_count": len(department.users),
    }


def require_department_manager(department: Department, user: User):
    if not user.has_role(SUPER_ADMIN) and not user.has_role(GRC_MANAGER):
        if not user.has_role(DEPARTMENT_MANAGER) or department.id not in {item.id for item in user.departments}:
            raise HTTPException(403, "You can manage only departments assigned to your account")


def apply_department_members(db: Session, department: Department, data: DepartmentCreate, user: User):
    member_ids = set(data.member_user_ids)
    if data.manager_user_id:
        member_ids.add(data.manager_user_id)
    members = db.scalars(select(User).where(User.id.in_(member_ids), User.organization_id == user.organization_id, User.is_active.is_(True))).all() if member_ids else []
    if len(members) != len(member_ids):
        raise HTTPException(422, "Choose active users from your organisation")
    manager = next((member for member in members if member.id == data.manager_user_id), None)
    if manager and not manager.has_role(DEPARTMENT_MANAGER):
        raise HTTPException(422, "The department manager must have the Department Manager role")
    department.manager_user_id = data.manager_user_id
    department.users = members


@router.get("/api/departments", tags=["Departments"])
def list_departments(db: Session = Depends(get_db), user: User = Depends(current_user)):
    if user.has_any_role(GLOBAL_ROLES):
        departments = db.scalars(select(Department).where(Department.organization_id == user.organization_id).order_by(Department.name)).all()
    else:
        departments = sorted((department for department in user.departments if department.is_active), key=lambda item: item.name.casefold())
    return [department_out(department, db) for department in departments]


@router.post("/api/departments", status_code=201, tags=["Departments"])
def create_department(data: DepartmentCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(*GLOBAL_ROLES))):
    department = Department(name=data.name, code=data.code, description=data.description, is_active=data.is_active, organization_id=user.organization_id)
    db.add(department)
    try:
        db.flush()
        apply_department_members(db, department, data, user)
        record_audit(db, user, "create", "department", department.id, department.name)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A department with this name or code already exists") from exc
    db.refresh(department)
    return department_out(department, db)


@router.put("/api/departments/{department_id}", tags=["Departments"])
def update_department(department_id: int, data: DepartmentCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(*GLOBAL_ROLES))):
    department = db.get(Department, department_id)
    if department is None or department.organization_id != user.organization_id:
        raise HTTPException(404, "Department not found")
    for key, value in data.model_dump(exclude={"member_user_ids", "manager_user_id"}).items():
        setattr(department, key, value)
    apply_department_members(db, department, data, user)
    try:
        record_audit(db, user, "update", "department", department.id, department.name)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A department with this name or code already exists") from exc
    db.refresh(department)
    return department_out(department, db)


@router.get("/api/departments/{department_id}/summary", tags=["Departments"])
def department_summary(department_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    department = db.get(Department, department_id)
    if department is None or department.organization_id != user.organization_id:
        raise HTTPException(404, "Department not found")
    require_department_manager(department, user)
    risks = db.scalars(select(Risk).where(Risk.department_id == department_id)).all()
    controls = db.scalars(select(Control).where(Control.department_id == department_id)).all()
    findings = db.scalars(select(Finding).where(Finding.department_id == department_id)).all()
    evidence = db.scalars(select(Evidence).where(Evidence.department_id == department_id).order_by(Evidence.uploaded_at.desc())).all()
    actions = db.scalars(select(FindingAction).join(Finding, Finding.id == FindingAction.finding_id).where(Finding.department_id == department_id)).all()
    today = date.today()
    return {
        "department": {"id": department.id, "name": department.name, "code": department.code},
        "risks": {"total": len(risks), "high_or_very_high": sum(item.inherent_rating in ("High", "Very high") for item in risks)},
        "controls": {"total": len(controls), "outstanding_assessments": sum(item.assessment_status != "Assessed" for item in controls)},
        "findings": {"open": sum(item.status not in ("Closed", "Remediated") for item in findings), "overdue_remediation": sum(bool(item.due_date and item.due_date < today and item.status.casefold() not in ("complete", "closed", "remediated")) for item in actions)},
        "evidence": {"total": len(evidence)},
        "records": {
            "risks": [{"id": item.id, "title": item.title, "rating": item.inherent_rating, "owner": item.owner, "status": item.status} for item in sorted(risks, key=lambda row: row.inherent_score, reverse=True)[:5]],
            "controls": [{"id": item.id, "reference": item.reference, "title": item.title, "status": item.assessment_status, "owner": item.owner, "due_date": item.due_date.isoformat() if item.due_date else None} for item in sorted(controls, key=lambda row: (row.due_date or date.max, row.title.casefold()))[:5]],
            "findings": [{"id": item.id, "reference": item.reference, "title": item.title, "severity": item.severity, "status": item.status, "due_date": item.due_date.isoformat() if item.due_date else None} for item in sorted(findings, key=lambda row: (row.due_date or date.max, row.title.casefold()))[:5]],
            "evidence": [{"id": item.id, "title": item.title, "filename": item.original_filename, "uploaded_at": item.uploaded_at.isoformat() if item.uploaded_at else None} for item in evidence[:5]],
        },
    }

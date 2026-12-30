from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.core.security import current_user, require_roles
from app.db.session import get_db
from app.models import Control, Department, Evidence, Finding, Risk, User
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
        "is_active": department.is_active,
        "member_count": len(department.users),
    }


def require_department_manager(department: Department, user: User):
    if not user.has_role(SUPER_ADMIN) and not user.has_role(GRC_MANAGER):
        if not user.has_role(DEPARTMENT_MANAGER) or department.id not in {item.id for item in user.departments}:
            raise HTTPException(403, "You can manage only departments assigned to your account")


@router.get("/api/departments", tags=["Departments"])
def list_departments(db: Session = Depends(get_db), user: User = Depends(current_user)):
    if user.has_any_role(GLOBAL_ROLES):
        departments = db.scalars(select(Department).where(Department.organization_id == user.organization_id).order_by(Department.name)).all()
    else:
        departments = sorted((department for department in user.departments if department.is_active), key=lambda item: item.name.casefold())
    return [department_out(department, db) for department in departments]


@router.post("/api/departments", status_code=201, tags=["Departments"])
def create_department(data: DepartmentCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(*GLOBAL_ROLES))):
    manager = db.get(User, data.manager_user_id) if data.manager_user_id else None
    if manager and (manager.organization_id != user.organization_id or not manager.is_active or not manager.has_role(DEPARTMENT_MANAGER)):
        raise HTTPException(422, "The department manager must be an active user with the Department Manager role")
    department = Department(**data.model_dump(), organization_id=user.organization_id)
    if manager:
        manager.departments.append(department)
    db.add(department)
    try:
        db.flush()
        record_audit(db, user, "create", "department", department.id, department.name)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A department with this name or code already exists") from exc
    db.refresh(department)
    return department_out(department, db)


@router.put("/api/departments/{department_id}", tags=["Departments"])
def update_department(department_id: int, data: DepartmentCreate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    department = db.get(Department, department_id)
    if department is None or department.organization_id != user.organization_id:
        raise HTTPException(404, "Department not found")
    require_department_manager(department, user)
    manager = db.get(User, data.manager_user_id) if data.manager_user_id else None
    if manager and (manager.organization_id != user.organization_id or not manager.is_active or not manager.has_role(DEPARTMENT_MANAGER)):
        raise HTTPException(422, "The department manager must be an active user with the Department Manager role")
    for key, value in data.model_dump().items():
        setattr(department, key, value)
    if manager and department_id not in {item.id for item in manager.departments}:
        manager.departments.append(department)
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
    today = date.today()
    return {
        "department": {"id": department.id, "name": department.name, "code": department.code},
        "risks": {"total": len(risks), "high_or_very_high": sum(item.inherent_rating in ("High", "Very high") for item in risks)},
        "controls": {"total": len(controls), "outstanding_assessments": sum(item.assessment_status != "Assessed" for item in controls)},
        "findings": {"open": sum(item.status not in ("Closed", "Remediated") for item in findings), "overdue_remediation": sum(bool(item.due_date and item.due_date < today and item.status not in ("Closed", "Remediated")) for item in findings)},
        "evidence": {"total": db.scalar(select(func.count(Evidence.id)).where(Evidence.department_id == department_id)) or 0},
    }

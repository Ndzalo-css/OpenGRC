import csv
import hashlib
from html import escape
import io
import json
import time
import uuid
from urllib.error import URLError
from urllib.request import Request, urlopen
import jwt
from datetime import date, timedelta
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request as FastAPIRequest, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import current_user, hash_password, require_roles, revoke_user_sessions
from app.audit import record_audit
from app.access_control import access_grant_effect
from app.auth_routes import router as auth_router
from app.access_routes import router as access_router
from app.department_routes import router as department_router
from app.organization_routes import router as organization_router
from app.db.session import engine, get_db
from app.models import Control, Department, Evidence, EvidenceDocumentVersion, Finding, FindingAction, FindingAssignment, FindingControlLink, FindingDocumentVersion, FindingRiskLink, Organization, Risk, RiskMilestone, RiskReassessment, SystemSetting, User
from app.roles import ALL_ROLES, AUDIT_MANAGERS, CONTROL_MANAGERS, CONTROL_OWNER, CONTROL_PERFORMER, DEPARTMENT_MANAGER, DEPARTMENT_MANAGERS, EVIDENCE_CONTRIBUTOR, EXECUTIVE, FINDING_ASSIGNEES, GRC_MANAGER, INTERNAL_AUDITOR, REMEDIATION_OWNER, RISK_APPROVER, RISK_MANAGERS, RISK_OFFICER, RISK_OWNER, REVIEWERS, SUPER_ADMIN
from app.schemas import ControlCreate, ControlOut, EvidenceOut, EvidenceUpdate, FindingCreate, FindingDocumentUpdate, FindingDocumentVersionOut, FindingOut, LoginInput, ReviewDecision, RiskCreate, RiskMilestoneStatusUpdate, RiskOut, RiskReassessmentCreate, RiskReassessmentOut

app = FastAPI(title=settings.app_name, description="Open-source GRC toolkit API", version="0.7.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(department_router)
app.include_router(organization_router)
app.include_router(access_router)
UPLOAD_DIR = Path(__file__).resolve().parents[1] / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
ALLOWED_UPLOAD_EXTENSIONS = {".pdf", ".txt", ".csv", ".png", ".jpg", ".jpeg", ".docx", ".xlsx", ".pptx"}
OFFICE_EDIT_EXTENSIONS = {".docx", ".pdf"}
ORG_WIDE_ROLES = (SUPER_ADMIN, GRC_MANAGER, INTERNAL_AUDITOR)
ORG_READ_ROLES = (*ORG_WIDE_ROLES, EXECUTIVE)


def user_department_ids(user: User) -> set[int]:
    return {department.id for department in user.departments if department.is_active}


def can_read_department_record(user: User, department_id: int | None, *, permission: str | None = None, entity_type: str | None = None, entity_id: int | None = None, organization_id: int | None = None) -> bool:
    if organization_id is not None and organization_id != user.organization_id:
        return False
    if permission:
        effect = access_grant_effect(user, permission, department_id=department_id, entity_type=entity_type, entity_id=entity_id)
        if effect == "deny":
            return False
        if effect == "allow":
            return True
    if user.has_any_role(ORG_READ_ROLES):
        return True
    if department_id is None:
        return True
    return user.has_role(DEPARTMENT_MANAGER) and department_id in user_department_ids(user)


def require_valid_department(user: User, department_id: int | None, db: Session):
    if department_id is None:
        return
    department = db.get(Department, department_id)
    if department is None or department.organization_id != user.organization_id or not department.is_active:
        raise HTTPException(422, "Choose an active department in this organisation")


def require_department_write(user: User, department_id: int | None, db: Session):
    require_valid_department(user, department_id, db)
    if user.has_any_role(ORG_WIDE_ROLES):
        return
    if department_id is None or department_id not in user_department_ids(user):
        raise HTTPException(403, "Choose a department assigned to your account")


def require_department_record_access(user: User, department_id: int | None):
    if not can_read_department_record(user, department_id):
        raise HTTPException(403, "This record belongs to a department outside your access")


def can_view_risk(user: User, record: Risk) -> bool:
    read_effect = access_grant_effect(user, "risk.read", department_id=record.department_id, entity_type="risk", entity_id=record.id)
    write_effect = access_grant_effect(user, "risk.write", department_id=record.department_id, entity_type="risk", entity_id=record.id)
    if record.organization_id != user.organization_id or read_effect == "deny":
        return False
    assigned_reviewer = record.acceptance_status == "Pending Review" and record.acceptance_reviewer_email.strip().casefold() == user.email.casefold()
    return read_effect == "allow" or write_effect == "allow" or assigned_reviewer or user.has_any_role(ORG_READ_ROLES) or record.department_id is None or (user.has_role(DEPARTMENT_MANAGER) and record.department_id in user_department_ids(user)) or record.owner_user_id == user.id


def can_view_control(user: User, record: Control) -> bool:
    read_effect = access_grant_effect(user, "control.read", department_id=record.department_id, entity_type="control", entity_id=record.id)
    write_effect = access_grant_effect(user, "control.write", department_id=record.department_id, entity_type="control", entity_id=record.id)
    if record.organization_id != user.organization_id or read_effect == "deny":
        return False
    return read_effect == "allow" or write_effect == "allow" or user.has_any_role(ORG_READ_ROLES) or record.department_id is None or (user.has_role(DEPARTMENT_MANAGER) and record.department_id in user_department_ids(user)) or control_is_assigned_to(record, user)


def control_is_owner(record: Control, user: User) -> bool:
    return record.owner_user_id == user.id or (user.has_role(CONTROL_OWNER) and record.owner.strip().casefold() == user.full_name.strip().casefold())


def control_is_performer(record: Control, user: User) -> bool:
    return user.has_responsibility(CONTROL_PERFORMER) and any(person.id == user.id for person in record.performers)


def control_is_assigned_to(record: Control, user: User) -> bool:
    return control_is_owner(record, user) or control_is_performer(record, user)


def can_view_finding(user: User, record: Finding) -> bool:
    read_effect = access_grant_effect(user, "finding.read", department_id=record.department_id, entity_type="finding", entity_id=record.id)
    write_effect = access_grant_effect(user, "finding.write", department_id=record.department_id, entity_type="finding", entity_id=record.id)
    if record.organization_id != user.organization_id or read_effect == "deny":
        return False
    return read_effect == "allow" or write_effect == "allow" or user.has_any_role(ORG_READ_ROLES) or record.department_id is None or (user.has_role(DEPARTMENT_MANAGER) and record.department_id in user_department_ids(user)) or finding_is_assigned_to(record, user)


def can_view_report_record(user: User, record, entity_type: str) -> bool:
    effect = access_grant_effect(user, "report.read", department_id=record.department_id, entity_type=entity_type, entity_id=record.id)
    record_read = access_grant_effect(user, f"{entity_type}.read", department_id=record.department_id, entity_type=entity_type, entity_id=record.id)
    record_write = access_grant_effect(user, f"{entity_type}.write", department_id=record.department_id, entity_type=entity_type, entity_id=record.id)
    if record.organization_id != user.organization_id or effect == "deny" or record_read == "deny":
        return False
    if effect == "allow" or record_read == "allow" or record_write == "allow":
        return True
    return {"risk": can_view_risk, "control": can_view_control, "finding": can_view_finding, "evidence": lambda actor, item: can_read_department_record(actor, item.department_id, organization_id=item.organization_id)}[entity_type](user, record)


def validate_report_department(user: User, department_id: int | None, db: Session):
    if department_id is None:
        return
    department = db.get(Department, department_id)
    if department is None or department.organization_id != user.organization_id or not department.is_active:
        raise HTTPException(404, "Department not found")
    effect = access_grant_effect(user, "report.read", department_id=department_id)
    if effect == "deny":
        raise HTTPException(403, "Report access to this department is denied")
    if effect != "allow" and not user.has_any_role(ORG_WIDE_ROLES) and department_id not in user_department_ids(user):
        raise HTTPException(403, "You do not have access to this department")


def require_operation(user: User, role_names, resource: str, action: str, department_id: int | None, db: Session, record_id: int | None = None) -> bool:
    require_valid_department(user, department_id, db)
    permission = f"{resource}.{action}"
    effect = access_grant_effect(user, permission, department_id=department_id, entity_type=resource, entity_id=record_id)
    if effect == "deny":
        raise HTTPException(403, f"Access to {resource} {action} was explicitly denied")
    if effect == "allow":
        return True
    if not user.has_any_role(role_names):
        raise HTTPException(403, f"Your role does not allow {resource} {action}")
    return False

STARTER_CONTROLS = [
    {
        "reference": "AC-001", "title": "User access reviews",
        "description": "Review user access to systems and applications and confirm it remains appropriate.",
        "objective": "Ensure access is authorised, appropriate to job responsibilities, and removed when no longer needed.",
        "classification": "Access Management", "control_type": "Detective", "frequency": "Quarterly",
    },
    {
        "reference": "AC-002", "title": "Privileged access management",
        "description": "Restrict, approve, and monitor privileged access to critical systems.",
        "objective": "Limit elevated access to authorised users and maintain accountability for privileged activity.",
        "classification": "Access Management", "control_type": "Preventive", "frequency": "Quarterly",
    },
    {
        "reference": "CM-001", "title": "Change approval process",
        "description": "Changes are documented, risk assessed, tested, and approved before implementation.",
        "objective": "Reduce the risk of unauthorised or unsuccessful changes affecting production services.",
        "classification": "Change Management", "control_type": "Preventive", "frequency": "Monthly",
    },
    {
        "reference": "CM-002", "title": "Emergency change management",
        "description": "Emergency changes receive documented justification and timely retrospective review.",
        "objective": "Allow urgent remediation while retaining oversight, traceability, and accountability.",
        "classification": "Change Management", "control_type": "Corrective", "frequency": "Monthly",
    },
    {
        "reference": "IT-001", "title": "Backup monitoring",
        "description": "Backup jobs are monitored, failures are investigated, and recovery is periodically validated.",
        "objective": "Support recovery of systems and data within approved recovery objectives.",
        "classification": "Backup & Recovery", "control_type": "Detective", "frequency": "Daily",
    },
    {
        "reference": "IT-002", "title": "Job scheduling monitoring",
        "description": "Scheduled IT jobs are monitored and failed or delayed runs are followed up.",
        "objective": "Ensure critical batch processing completes accurately and exceptions are resolved.",
        "classification": "IT Operations", "control_type": "Detective", "frequency": "Daily",
    },
]


def seed_starter_controls():
    """Add clearly labelled examples once, without restoring controls later deleted by a user."""
    with Session(engine) as db:
        if db.get(SystemSetting, "itgc_starter_examples_v1") is not None:
            return
        if db.scalar(select(Control.id).limit(1)) is None:
            organization_id = db.scalar(select(Organization.id).order_by(Organization.id).limit(1))
            if organization_id is not None:
                db.add_all([Control(**item, organization_id=organization_id, is_starter=True) for item in STARTER_CONTROLS])
        db.add(SystemSetting(key="itgc_starter_examples_v1", value="added"))
        db.commit()


def seed_initial_admin():
    email = settings.initial_admin_email.strip().casefold()
    password = settings.initial_admin_password
    if not email and not password:
        return
    if not email or len(password) < 12:
        raise RuntimeError("Set both INITIAL_ADMIN_EMAIL and an INITIAL_ADMIN_PASSWORD of at least 12 characters")
    try:
        LoginInput(email=email, password=password)
    except Exception as exc:
        raise RuntimeError("INITIAL_ADMIN_EMAIL must be a valid email address") from exc
    with Session(engine) as db:
        if db.scalar(select(User.id).limit(1)) is not None:
            return
        organization_id = db.scalar(select(Organization.id).order_by(Organization.id).limit(1))
        if organization_id is None:
            raise RuntimeError("Create an organisation before configuring the initial administrator")
        user = User(organization_id=organization_id, email=email, first_name="Workspace", last_name="Admin", full_name="Workspace Admin", password_hash=hash_password(password), role=SUPER_ADMIN, is_active=True)
        db.add(user)
        db.flush()
        record_audit(db, user, "bootstrap", "user", user.id, "Initial administrator account created")
        db.commit()


@app.get("/")
def root():
    return {"name": "Khula Control Point API", "version": "0.6.0", "docs": "/docs"}


@app.get("/api/health")
def health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {"status": "healthy", "database": "connected"}
    except SQLAlchemyError:
        return {"status": "degraded", "database": "unavailable"}


@app.get("/api/risks", response_model=list[RiskOut], tags=["Risk Register"])
def list_risks(db: Session = Depends(get_db), user: User = Depends(current_user)):
    risks = db.scalars(select(Risk).order_by(Risk.id.desc())).all()
    return [risk for risk in risks if can_view_risk(user, risk)]


@app.get("/api/risk-owners", tags=["Risk Register"])
def list_risk_owners(db: Session = Depends(get_db), _user: User = Depends(current_user)):
    people = db.scalars(select(User).where(User.organization_id == _user.organization_id, User.is_active.is_(True)).order_by(User.full_name)).all()
    if not _user.has_any_role(ORG_WIDE_ROLES):
        allowed_departments = user_department_ids(_user)
        people = [person for person in people if person.id == _user.id or allowed_departments.intersection(user_department_ids(person))]
    return [{"id": person.id, "email": person.email, "full_name": person.full_name, "job_title": person.job_title, "department": person.department or "", "roles": person.effective_roles, "responsibilities": person.effective_responsibilities, "department_ids": sorted(user_department_ids(person)), "department_names": [department.name for department in person.departments]} for person in people]


def apply_risk_owner(data: RiskCreate, obj: Risk, db: Session, actor: User):
    if data.owner_user_id is None:
        raise HTTPException(422, "Select an active user as the risk owner")
    person = db.get(User, data.owner_user_id)
    if person is None or person.organization_id != actor.organization_id or not person.is_active:
        raise HTTPException(422, "Choose an active user account as the risk owner")
    if data.department_id and data.department_id not in user_department_ids(person) and not actor.has_any_role(ORG_WIDE_ROLES) and access_grant_effect(actor, "risk.write", department_id=data.department_id, entity_type="risk", entity_id=obj.id) != "allow":
        raise HTTPException(422, "The risk owner must belong to the selected department")
    obj.department_id = data.department_id
    obj.owner_user_id = person.id
    obj.owner = person.full_name


def apply_risk_details(data: RiskCreate, obj: Risk, db: Session, actor: User):
    apply_risk_owner(data, obj, db, actor)
    validate_reviewer(data.acceptance_reviewer_email, db, actor.organization_id)
    if data.treatment == "Accept" and not data.acceptance_reviewer_email:
        raise HTTPException(422, "Assign a GRC Manager, Auditor, Super Administrator, or GRC Officer to review risk acceptance")
    if data.treatment == "Accept" and data.acceptance_status in ("Not Required", "Rejected"):
        obj.acceptance_status = "Pending Review"
    elif data.treatment != "Accept":
        obj.acceptance_status = "Not Required"
    obj.milestones.clear()
    for milestone in data.milestones:
        owner = db.get(User, milestone.owner_user_id) if milestone.owner_user_id else None
        if milestone.owner_user_id and (owner is None or not owner.is_active):
            raise HTTPException(422, "Risk milestone owners must be active user accounts")
        if owner and data.department_id and data.department_id not in user_department_ids(owner) and not actor.has_any_role(ORG_WIDE_ROLES) and access_grant_effect(actor, "risk.write", department_id=data.department_id, entity_type="risk", entity_id=obj.id) != "allow":
            raise HTTPException(422, "Risk milestone owners must belong to the risk’s department")
        milestone_values = milestone.model_dump()
        milestone_values["owner"] = owner.full_name if owner else milestone.owner
        obj.milestones.append(RiskMilestone(**milestone_values))


@app.post("/api/risks", response_model=RiskOut, status_code=201, tags=["Risk Register"])
def create_risk(data: RiskCreate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    explicit_access = require_operation(user, RISK_MANAGERS, "risk", "write", data.department_id, db)
    if not explicit_access:
        require_department_write(user, data.department_id, db)
    obj = Risk(**data.model_dump(exclude={"milestones"}), organization_id=user.organization_id)
    apply_risk_details(data, obj, db, user)
    if not explicit_access and user.has_role(RISK_OFFICER) and not user.has_role(DEPARTMENT_MANAGER) and not user.has_any_role(ORG_WIDE_ROLES) and obj.owner_user_id != user.id:
        raise HTTPException(403, "Risk Officers can create risks they own in their assigned departments")
    if obj.acceptance_status == "Pending Review":
        if data.acceptance_reviewer_email.casefold() == user.email.casefold():
            raise HTTPException(422, "Assign a different user to review your risk acceptance")
        obj.acceptance_submitted_by_user_id = user.id
    db.add(obj)
    db.flush()
    record_audit(db, user, "create", "risk", obj.id, obj.title)
    db.commit()
    db.refresh(obj)
    return obj


@app.get("/api/risks/{risk_id}", response_model=RiskOut, tags=["Risk Register"])
def get_risk(risk_id: int, db: Session = Depends(get_db), _user: User = Depends(current_user)):
    obj = db.get(Risk, risk_id)
    if not obj or obj.organization_id != _user.organization_id:
        raise HTTPException(404, "Risk not found")
    if not can_view_risk(_user, obj):
        raise HTTPException(403, "This risk is outside your department and assigned records")
    return obj


@app.get("/api/risks/{risk_id}/reassessments", response_model=list[RiskReassessmentOut], tags=["Risk Register"])
def list_risk_reassessments(risk_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    risk = db.get(Risk, risk_id)
    if risk is None or risk.organization_id != user.organization_id:
        raise HTTPException(404, "Risk not found")
    if not can_view_risk(user, risk):
        raise HTTPException(403, "This risk is outside your department and assigned records")
    rows = db.execute(select(RiskReassessment, User.full_name).join(User, User.id == RiskReassessment.user_id).where(RiskReassessment.risk_id == risk_id).order_by(RiskReassessment.created_at.desc(), RiskReassessment.id.desc())).all()
    return [{**{key: getattr(item, key) for key in ("id", "user_id", "assessed_on", "residual_likelihood", "residual_impact", "notes", "next_reassessment_date", "created_at")}, "assessed_by": full_name} for item, full_name in rows]


@app.post("/api/risks/{risk_id}/reassessments", response_model=RiskReassessmentOut, status_code=201, tags=["Risk Register"])
def submit_risk_reassessment(risk_id: int, data: RiskReassessmentCreate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    risk = db.get(Risk, risk_id)
    if risk is None or risk.organization_id != user.organization_id:
        raise HTTPException(404, "Risk not found")
    assigned_owner = user.has_responsibility(RISK_OWNER) and risk.owner_user_id == user.id
    if not assigned_owner:
        explicit_access = require_operation(user, RISK_MANAGERS, "risk", "write", risk.department_id, db, risk.id)
        if not explicit_access:
            require_department_write(user, risk.department_id, db)
    elif access_grant_effect(user, "risk.write", department_id=risk.department_id, entity_type="risk", entity_id=risk.id) == "deny":
        raise HTTPException(403, "Access to this risk was explicitly denied")
    if risk.status == "Closed":
        raise HTTPException(409, "A closed risk cannot be reassessed")
    if risk.acceptance_status == "Pending Review":
        raise HTTPException(409, "Complete the pending risk acceptance review before reassessing")
    if risk.reassessment_date is None or risk.reassessment_date > date.today() + timedelta(days=7):
        raise HTTPException(409, "This risk is not yet due for reassessment")
    if data.next_reassessment_date <= date.today():
        raise HTTPException(422, "Choose a future date for the next reassessment")
    assessment = RiskReassessment(
        risk_id=risk.id,
        user_id=user.id,
        assessed_on=date.today(),
        residual_likelihood=data.residual_likelihood,
        residual_impact=data.residual_impact,
        notes=data.notes.strip(),
        next_reassessment_date=data.next_reassessment_date,
    )
    risk.residual_likelihood = data.residual_likelihood
    risk.residual_impact = data.residual_impact
    risk.reassessment_date = data.next_reassessment_date
    db.add(assessment)
    record_audit(db, user, "reassess", "risk", risk.id, f"Residual score {data.residual_likelihood * data.residual_impact}/25; next review {data.next_reassessment_date.isoformat()}")
    db.commit()
    db.refresh(assessment)
    return {"id": assessment.id, "user_id": user.id, "assessed_by": user.full_name, "assessed_on": assessment.assessed_on, "residual_likelihood": assessment.residual_likelihood, "residual_impact": assessment.residual_impact, "notes": assessment.notes, "next_reassessment_date": assessment.next_reassessment_date, "created_at": assessment.created_at}


@app.put("/api/risks/{risk_id}", response_model=RiskOut, tags=["Risk Register"])
def update_risk(risk_id: int, data: RiskCreate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Risk, risk_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Risk not found")
    assigned_risk_owner = user.has_responsibility(RISK_OWNER) and obj.owner_user_id == user.id
    risk_manager = user.has_any_role(RISK_MANAGERS)
    if assigned_risk_owner and not risk_manager:
        effect = access_grant_effect(user, "risk.write", department_id=obj.department_id, entity_type="risk", entity_id=obj.id)
        if effect == "deny":
            raise HTTPException(403, "Access to this risk was explicitly denied")
        explicit_access = effect == "allow"
        protected_fields = ("title", "description", "category", "owner", "owner_user_id", "department_id", "likelihood", "impact", "treatment", "status", "acceptance_status", "acceptance_reviewer_email", "acceptance_notes")
        if any(getattr(data, field) != getattr(obj, field) for field in protected_fields):
            raise HTTPException(403, "Risk Owners can update the treatment plan, implementation date, residual assessment, and reassessment date on their assigned risks")
        if obj.treatment == "Mitigate" and (not data.treatment_plan.strip() or not data.implementation_date):
            raise HTTPException(422, "Add a mitigation plan and target implementation date before saving this assigned risk")
    else:
        explicit_access = require_operation(user, RISK_MANAGERS, "risk", "write", obj.department_id, db, obj.id)
    if not explicit_access:
        require_department_write(user, obj.department_id, db)
        require_department_write(user, data.department_id, db)
    else:
        require_valid_department(user, data.department_id, db)
    if not explicit_access and user.has_role(RISK_OFFICER) and not user.has_role(DEPARTMENT_MANAGER) and not user.has_any_role(ORG_WIDE_ROLES) and obj.owner_user_id != user.id:
        raise HTTPException(403, "Risk Officers can update only risks assigned to them")
    for key, value in data.model_dump(exclude={"milestones"}).items():
        setattr(obj, key, value)
    apply_risk_details(data, obj, db, user)
    if obj.acceptance_status == "Pending Review":
        if data.acceptance_reviewer_email.casefold() == user.email.casefold():
            raise HTTPException(422, "Assign a different user to review your risk acceptance")
        obj.acceptance_submitted_by_user_id = user.id
    elif data.treatment != "Accept":
        obj.acceptance_submitted_by_user_id = None
    record_audit(db, user, "update", "risk", obj.id, obj.title)
    db.commit()
    db.refresh(obj)
    return obj


@app.put("/api/risks/{risk_id}/milestones/{milestone_id}", tags=["Risk Register"])
def update_risk_milestone(risk_id: int, milestone_id: int, data: RiskMilestoneStatusUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(*RISK_MANAGERS, INTERNAL_AUDITOR, RISK_OWNER, *FINDING_ASSIGNEES))):
    risk = db.get(Risk, risk_id)
    if risk is None or risk.organization_id != user.organization_id:
        raise HTTPException(404, "Risk not found")
    if not can_view_risk(user, risk):
        raise HTTPException(403, "This risk is outside your department and assigned records")
    milestone = db.get(RiskMilestone, milestone_id)
    if milestone is None or milestone.risk_id != risk_id:
        raise HTTPException(404, "Risk treatment milestone not found")
    if (user.has_any_role(FINDING_ASSIGNEES) or user.has_responsibility(RISK_OWNER)) and not user.has_any_role((*RISK_MANAGERS, INTERNAL_AUDITOR)) and milestone.owner_user_id != user.id:
        raise HTTPException(403, "This milestone is not assigned to you")
    milestone.status = data.status
    record_audit(db, user, "update", "risk_milestone", milestone.id, f"Risk #{risk_id}: {milestone.title} -> {data.status}")
    db.commit()
    return {"id": milestone.id, "status": milestone.status}


@app.delete("/api/risks/{risk_id}", status_code=204, tags=["Risk Register"])
def delete_risk(risk_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(SUPER_ADMIN, GRC_MANAGER))):
    obj = db.get(Risk, risk_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Risk not found")
    record_audit(db, user, "delete", "risk", obj.id, obj.title)
    db.delete(obj)
    db.commit()


@app.get("/api/controls", response_model=list[ControlOut], tags=["ITGC Controls"])
def list_controls(db: Session = Depends(get_db), user: User = Depends(current_user)):
    controls = db.scalars(select(Control).order_by(Control.reference)).all()
    return [control for control in controls if can_view_control(user, control)]


def apply_control_assignments(data: ControlCreate, obj: Control, db: Session, actor: User):
    person = db.get(User, data.owner_user_id) if data.owner_user_id else None
    if data.owner_user_id and (person is None or not person.is_active or not person.has_role(CONTROL_OWNER)):
        raise HTTPException(422, "Choose an active Control Owner account")
    if person and person.organization_id != actor.organization_id:
        raise HTTPException(422, "The control owner must belong to this organisation")
    if person and data.department_id and data.department_id not in user_department_ids(person) and not actor.has_any_role(ORG_WIDE_ROLES) and access_grant_effect(actor, "control.write", department_id=data.department_id, entity_type="control", entity_id=obj.id) != "allow":
        raise HTTPException(422, "The control owner must belong to the selected department")
    if data.owner and person is None:
        raise HTTPException(422, "Select the control owner’s user account")
    obj.owner_user_id = person.id if person else None
    obj.owner = person.full_name if person else ""
    obj.department_id = data.department_id
    performer_ids = list(dict.fromkeys(data.performer_user_ids))
    performers = db.scalars(select(User).where(User.id.in_(performer_ids))).all() if performer_ids else []
    by_id = {performer.id: performer for performer in performers}
    if len(by_id) != len(performer_ids):
        raise HTTPException(422, "Choose active Control Performer accounts")
    for performer_id in performer_ids:
        performer = by_id[performer_id]
        if performer.organization_id != actor.organization_id or not performer.is_active or not performer.has_responsibility(CONTROL_PERFORMER):
            raise HTTPException(422, "Choose active users with the Control Performer responsibility")
        if data.department_id and data.department_id not in user_department_ids(performer) and not actor.has_any_role(ORG_WIDE_ROLES) and access_grant_effect(actor, "control.write", department_id=data.department_id, entity_type="control", entity_id=obj.id) != "allow":
            raise HTTPException(422, "Control performers must belong to the selected department")
    obj.performers = [by_id[performer_id] for performer_id in performer_ids]


def validate_reviewer(reviewer_email: str, db: Session, organization_id: int):
    if not reviewer_email:
        return
    reviewer = db.scalar(select(User).where(func.lower(User.email) == reviewer_email.strip().casefold(), User.organization_id == organization_id, User.is_active.is_(True)))
    if reviewer is None or not reviewer.has_any_role(REVIEWERS):
        raise HTTPException(422, "Choose an active GRC Manager, Auditor, Super Administrator, or GRC Officer as the reviewer")


@app.get("/api/reviewers", tags=["Workflow"])
def list_reviewers(db: Session = Depends(get_db), _user: User = Depends(current_user)):
    reviewers = [person for person in db.scalars(select(User).where(User.organization_id == _user.organization_id, User.is_active.is_(True)).order_by(User.full_name)).all() if person.has_any_role(REVIEWERS)]
    return [{"id": reviewer.id, "email": reviewer.email, "full_name": reviewer.full_name, "job_title": reviewer.job_title, "department": reviewer.department or "", "department_names": [department.name for department in reviewer.departments], "role": reviewer.role, "roles": reviewer.effective_roles, "responsibilities": reviewer.effective_responsibilities} for reviewer in reviewers]


@app.get("/api/finding-assignees", tags=["Audit Findings"])
def list_finding_assignees(db: Session = Depends(get_db), _user: User = Depends(current_user)):
    people = [person for person in db.scalars(select(User).where(User.organization_id == _user.organization_id, User.is_active.is_(True)).order_by(User.full_name)).all() if person.has_any_role(FINDING_ASSIGNEES)]
    return [{"id": person.id, "email": person.email, "full_name": person.full_name, "job_title": person.job_title, "department": person.department or "", "department_names": [department.name for department in person.departments], "role": person.role, "roles": person.effective_roles, "responsibilities": person.effective_responsibilities} for person in people]


@app.get("/api/tasks", tags=["Workflow"])
def list_tasks(db: Session = Depends(get_db), user: User = Depends(current_user)):
    today = date.today()
    reminder_date = today + timedelta(days=7)
    tasks = []

    def add_task(entity, record, kind, title, assignee, due_date):
        tasks.append({
            "id": f"{entity}:{record.id}:{kind}", "entity": entity, "entity_id": record.id,
            "reference": getattr(record, "reference", f"RISK-{record.id:03d}"), "title": title, "kind": kind, "assignee": assignee,
            "record_title": record.title, "department_id": record.department_id,
            "due_date": due_date.isoformat() if due_date else None,
            "overdue": bool(due_date and due_date < today),
            "reminder": bool(due_date and due_date <= reminder_date),
        })

    owner_name = user.full_name.strip().casefold()
    controls = db.scalars(select(Control).where(Control.organization_id == user.organization_id).order_by(Control.due_date, Control.reference)).all()
    for control in controls:
        if control_is_assigned_to(control, user) and control.assessment_status != "Assessed" and control.review_status != "Pending Review":
            add_task("control", control, "assessment", "Complete control assessment", user.full_name, control.due_date)
        control_is_own = control_is_assigned_to(control, user)
        if control.review_status == "Pending Review" and not control_is_own and control.submitted_by_user_id != user.id and (user.has_role(SUPER_ADMIN) or control.reviewer_email.casefold() == user.email.casefold()):
            add_task("control", control, "review", "Review control assessment", user.full_name, control.due_date)

    findings = db.scalars(select(Finding).where(Finding.organization_id == user.organization_id).order_by(Finding.due_date, Finding.reference)).all()
    for finding in findings:
        assigned = any(item.user_id == user.id for item in finding.assignments)
        legacy_assigned = not finding.assignments and finding.owner.strip().casefold() == owner_name
        if (assigned or legacy_assigned) and finding.status not in ("Remediated", "Closed") and finding.review_status != "Pending Review":
            add_task("finding", finding, "remediation", "Complete finding remediation", finding.owner, finding.due_date)
        if finding.review_status == "Pending Review" and not assigned and finding.submitted_by_user_id != user.id and (user.has_role(SUPER_ADMIN) or finding.reviewer_email.casefold() == user.email.casefold()):
            add_task("finding", finding, "review", "Review finding remediation", user.full_name, finding.due_date)
        if finding.status not in ("Closed", "Remediated"):
            for action in finding.actions:
                if action.owner_user_id == user.id and action.status != "Complete":
                    add_task("finding", finding, f"action-{action.id}", action.title, action.owner, action.due_date)

    risks = db.scalars(select(Risk).where(Risk.organization_id == user.organization_id).order_by(Risk.id)).all()
    for risk in risks:
        if risk.owner_user_id == user.id and risk.status != "Closed" and risk.acceptance_status != "Pending Review":
            if risk.treatment == "Mitigate" and (not risk.treatment_plan.strip() or not risk.implementation_date):
                add_task("risk", risk, "owner-follow-up", "Add mitigation plan and implementation date", risk.owner, risk.implementation_date)
            elif risk.reassessment_date and risk.reassessment_date <= reminder_date:
                add_task("risk", risk, "reassessment", "Reassess residual risk", risk.owner, risk.reassessment_date)
        for milestone in risk.milestones:
            if milestone.owner_user_id == user.id and milestone.status != "Complete":
                add_task("risk", risk, f"milestone-{milestone.id}", milestone.title, milestone.owner, milestone.due_date)
        if risk.acceptance_status == "Pending Review" and risk.owner_user_id != user.id and risk.acceptance_submitted_by_user_id != user.id and (user.has_role(SUPER_ADMIN) or risk.acceptance_reviewer_email.casefold() == user.email.casefold()):
            add_task("risk", risk, "acceptance-review", "Review risk acceptance", user.full_name, risk.reassessment_date)

    tasks.sort(key=lambda item: (not item["overdue"], item["due_date"] or "9999-12-31", item["reference"]))
    return {"items": tasks, "overdue": sum(task["overdue"] for task in tasks), "reminders": sum(task["reminder"] for task in tasks), "pending_reviews": sum(task["kind"] in ("review", "acceptance-review") for task in tasks)}


@app.post("/api/workflow/{entity}/{record_id}/decision", tags=["Workflow"])
def decide_review(entity: str, record_id: int, data: ReviewDecision, db: Session = Depends(get_db), user: User = Depends(require_roles(*REVIEWERS))):
    model = Control if entity == "control" else Finding if entity == "finding" else Risk if entity == "risk" else None
    if model is None:
        raise HTTPException(404, "Workflow item not found")
    record = db.get(model, record_id)
    if record is None or record.organization_id != user.organization_id:
        raise HTTPException(404, "Workflow item not found")
    if entity == "risk" and (record.owner_user_id == user.id or record.acceptance_submitted_by_user_id == user.id):
        raise HTTPException(403, "Segregation of duties prevents a user from approving their own risk acceptance")
    if entity == "control" and (record.submitted_by_user_id == user.id or control_is_assigned_to(record, user)):
        raise HTTPException(403, "Segregation of duties prevents assigned control staff from approving their own control assessment")
    if entity == "finding" and (record.submitted_by_user_id == user.id or any(item.user_id == user.id for item in record.assignments)):
        raise HTTPException(403, "Segregation of duties prevents a user from approving their own finding response")
    review_status = record.acceptance_status if entity == "risk" else record.review_status
    if review_status != "Pending Review":
        raise HTTPException(409, "This item is not waiting for review")
    reviewer_email = record.acceptance_reviewer_email if entity == "risk" else record.reviewer_email
    if not user.has_role(SUPER_ADMIN) and reviewer_email.casefold() != user.email.casefold():
        raise HTTPException(403, "Only the assigned reviewer or a Super Administrator can decide this review")
    if entity == "risk":
        record.acceptance_status = "Rejected" if data.decision == "Changes Requested" else "Approved"
        record.acceptance_notes = data.notes
    else:
        record.review_status = data.decision
        record.review_notes = data.notes
    if data.decision == "Changes Requested" and entity != "risk":
        if entity == "control":
            record.assessment_status = "In Progress"
            record.rating = None
        else:
            record.status = "In Progress"
    elif entity == "finding":
        record.status = "Closed"
    version_note = ""
    if entity == "finding":
        record.reviewed_document_version = db.scalar(select(func.max(FindingDocumentVersion.version_number)).where(FindingDocumentVersion.finding_id == record.id)) or 0
        version_note = f" Â· document version {record.reviewed_document_version}"
    review_reference = getattr(record, "reference", f"RISK-{record.id:03d}")
    record_audit(db, user, data.decision.lower().replace(" ", "_"), f"{entity}_review", record.id, f"{data.notes or review_reference}{version_note}")
    db.commit()
    return {"id": record.id, "review_status": record.acceptance_status if entity == "risk" else record.review_status, "status": getattr(record, "assessment_status", getattr(record, "status", ""))}


@app.post("/api/controls", response_model=ControlOut, status_code=201, tags=["ITGC Controls"])
def create_control(data: ControlCreate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    explicit_access = require_operation(user, CONTROL_MANAGERS, "control", "write", data.department_id, db)
    if not explicit_access:
        require_department_write(user, data.department_id, db)
    validate_reviewer(data.reviewer_email, db, user.organization_id)
    obj = Control(**data.model_dump(exclude={"performer_user_ids"}), organization_id=user.organization_id, is_starter=False)
    apply_control_assignments(data, obj, db, user)
    db.add(obj)
    try:
        db.flush()
        record_audit(db, user, "create", "control", obj.id, obj.reference)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A control with this reference already exists") from exc
    db.refresh(obj)
    return obj


@app.get("/api/controls/{control_id}", response_model=ControlOut, tags=["ITGC Controls"])
def get_control(control_id: int, db: Session = Depends(get_db), _user: User = Depends(current_user)):
    obj = db.get(Control, control_id)
    if not obj or obj.organization_id != _user.organization_id:
        raise HTTPException(404, "Control not found")
    if not can_view_control(_user, obj):
        raise HTTPException(403, "This control is outside your department and assigned records")
    return obj


@app.put("/api/controls/{control_id}", response_model=ControlOut, tags=["ITGC Controls"])
def update_control(control_id: int, data: ControlCreate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Control, control_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Control not found")
    explicit_access = require_operation(user, (*CONTROL_MANAGERS, CONTROL_OWNER, CONTROL_PERFORMER), "control", "write", obj.department_id, db, obj.id)
    assigned_owner = control_is_owner(obj, user)
    assigned_performer = control_is_performer(obj, user)
    if not explicit_access and not user.has_any_role(CONTROL_MANAGERS) and not assigned_owner and not assigned_performer:
        raise HTTPException(403, "Control Owners and assigned Control Performers can update only their assigned controls")
    if not explicit_access:
        require_department_write(user, obj.department_id, db)
        require_department_write(user, data.department_id, db)
    else:
        require_valid_department(user, data.department_id, db)
    if not explicit_access and not user.has_any_role(CONTROL_MANAGERS) and (assigned_owner or assigned_performer):
        if data.owner_user_id != obj.owner_user_id:
            raise HTTPException(403, "Assigned control staff cannot reassign control ownership")
        if sorted(data.performer_user_ids) != sorted(obj.performer_user_ids):
            raise HTTPException(403, "Assigned control staff cannot reassign control performers")
    if not explicit_access and assigned_performer and not assigned_owner and not user.has_any_role(CONTROL_MANAGERS):
        assessment_fields = {"assessment_status", "rating", "assessment_notes", "evidence_description"}
        submitted = data.model_dump(exclude={"performer_user_ids"})
        if any(getattr(obj, key) != value for key, value in submitted.items() if key not in assessment_fields):
            raise HTTPException(403, "Control Performers can update assessment status, rating, notes, and evidence requirements only")
    if not explicit_access and not user.has_any_role(CONTROL_MANAGERS) and (assigned_owner or assigned_performer):
        if data.reviewer_email != obj.reviewer_email or data.review_status != obj.review_status:
            raise HTTPException(403, "Assigned control staff cannot change reviewer assignments or review decisions")
    else:
        validate_reviewer(data.reviewer_email, db, user.organization_id)
    values = data.model_dump(exclude={"performer_user_ids"})
    apply_control_assignments(data, obj, db, user)
    submitting_assessment = data.assessment_status == "Assessed" and (obj.assessment_status != "Assessed" or obj.review_status in ("Not Submitted", "Changes Requested"))
    if submitting_assessment:
        if not obj.reviewer_email:
            raise HTTPException(422, "Assign a reviewer before assessment submission")
        if obj.reviewer_email.casefold() == user.email.casefold():
            raise HTTPException(422, "Assign a different user to review your control assessment")
        values["review_status"] = "Pending Review"
        values["review_notes"] = ""
        obj.submitted_by_user_id = user.id
    elif data.assessment_status != "Assessed":
        obj.submitted_by_user_id = None
    for key, value in values.items():
        setattr(obj, key, value)
    try:
        record_audit(db, user, "update", "control", obj.id, obj.reference)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A control with this reference already exists") from exc
    db.refresh(obj)
    return obj


@app.delete("/api/controls/{control_id}", status_code=204, tags=["ITGC Controls"])
def delete_control(control_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(SUPER_ADMIN, GRC_MANAGER))):
    obj = db.get(Control, control_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Control not found")
    record_audit(db, user, "delete", "control", obj.id, obj.reference)
    db.delete(obj)
    db.commit()


def validate_finding_links(data: FindingCreate, db: Session, actor: User):
    control_ids = set(data.control_ids) | ({data.control_id} if data.control_id else set())
    risk_ids = set(data.risk_ids) | ({data.risk_id} if data.risk_id else set())
    linked_controls = db.scalars(select(Control).where(Control.id.in_(control_ids))).all() if control_ids else []
    linked_risks = db.scalars(select(Risk).where(Risk.id.in_(risk_ids))).all() if risk_ids else []
    if len(linked_controls) != len(control_ids) or any(item.organization_id != actor.organization_id for item in linked_controls):
        raise HTTPException(404, "A linked control was not found")
    if len(linked_risks) != len(risk_ids) or any(item.organization_id != actor.organization_id for item in linked_risks):
        raise HTTPException(404, "A linked risk was not found")
    if data.department_id and not actor.has_any_role(ORG_WIDE_ROLES):
        if any(item.department_id not in (None, data.department_id) for item in (*linked_controls, *linked_risks)):
            raise HTTPException(422, "Linked risks and controls must be organisation-wide or belong to the finding's department")
    if data.assignee_ids:
        people = [person for person in db.scalars(select(User).where(User.id.in_(set(data.assignee_ids)), User.organization_id == actor.organization_id, User.is_active.is_(True))).all() if person.has_any_role(FINDING_ASSIGNEES)]
        if len(people) != len(set(data.assignee_ids)):
            raise HTTPException(422, "Choose active Control Owner or Remediation Owner accounts for the finding assignments")


def validate_finding_assignee_scope(data: FindingCreate, db: Session, actor: User, explicit_access: bool):
    if not data.department_id or explicit_access or actor.has_any_role(ORG_WIDE_ROLES):
        return
    selected_risk_ids = set(data.risk_ids) | ({data.risk_id} if data.risk_id else set())
    selected_control_ids = set(data.control_ids) | ({data.control_id} if data.control_id else set())
    linked_risk_owner_ids = set(db.scalars(select(Risk.owner_user_id).where(Risk.id.in_(selected_risk_ids), Risk.organization_id == actor.organization_id, Risk.owner_user_id.is_not(None))).all()) if selected_risk_ids else set()
    linked_control_owner_ids = set(db.scalars(select(Control.owner_user_id).where(Control.id.in_(selected_control_ids), Control.organization_id == actor.organization_id, Control.owner_user_id.is_not(None))).all()) if selected_control_ids else set()
    people = db.scalars(select(User).where(User.id.in_(set(data.assignee_ids)), User.organization_id == actor.organization_id, User.is_active.is_(True))).all() if data.assignee_ids else []
    allowed_record_assignees = linked_risk_owner_ids | linked_control_owner_ids
    if any(data.department_id not in user_department_ids(person) and person.id not in allowed_record_assignees for person in people):
        raise HTTPException(422, "Finding assignees must belong to the finding's department or own a linked risk or control")


def apply_finding_assignees(obj: Finding, data: FindingCreate, db: Session):
    people = db.scalars(select(User).where(User.id.in_(set(data.assignee_ids)), User.organization_id == obj.organization_id)).all() if data.assignee_ids else []
    obj.assignments.clear()
    obj.assignments.extend(FindingAssignment(user_id=person.id) for person in people)
    obj.owner = ", ".join(person.full_name for person in sorted(people, key=lambda item: item.full_name.casefold()))[:120]


def apply_finding_links(obj: Finding, data: FindingCreate):
    risk_ids = sorted(set(data.risk_ids) | ({data.risk_id} if data.risk_id else set()))
    control_ids = sorted(set(data.control_ids) | ({data.control_id} if data.control_id else set()))
    obj.risk_id = risk_ids[0] if risk_ids else None
    obj.control_id = control_ids[0] if control_ids else None
    obj.risk_links.clear()
    obj.risk_links.extend(FindingRiskLink(risk_id=risk_id) for risk_id in risk_ids)
    obj.control_links.clear()
    obj.control_links.extend(FindingControlLink(control_id=control_id) for control_id in control_ids)


def apply_finding_actions(obj: Finding, data: FindingCreate, db: Session, actor: User):
    obj.actions.clear()
    action_owner_ids = set()
    for action in data.actions:
        owner = db.get(User, action.owner_user_id) if action.owner_user_id else None
        if action.owner_user_id and (owner is None or owner.organization_id != actor.organization_id or not owner.is_active or not owner.has_any_role(FINDING_ASSIGNEES)):
            raise HTTPException(422, "Finding action owners must be active Control Owner or Remediation Owner accounts")
        if owner and data.department_id and data.department_id not in user_department_ids(owner) and not actor.has_any_role(ORG_WIDE_ROLES) and access_grant_effect(actor, "finding.write", department_id=data.department_id, entity_type="finding", entity_id=obj.id) != "allow":
            raise HTTPException(422, "Remediation owners must belong to the finding’s department")
        values = action.model_dump(exclude={"id"})
        values["owner"] = owner.full_name if owner else action.owner
        obj.actions.append(FindingAction(**values))
        if owner:
            action_owner_ids.add(owner.id)
    assigned_ids = {item.user_id for item in obj.assignments}
    obj.assignments.extend(FindingAssignment(user_id=user_id) for user_id in action_owner_ids - assigned_ids)


def snapshot_finding_document(obj: Finding, user: User, db: Session):
    latest = db.scalar(select(func.max(FindingDocumentVersion.version_number)).where(FindingDocumentVersion.finding_id == obj.id)) or 0
    db.add(FindingDocumentVersion(finding_id=obj.id, version_number=latest + 1, content=obj.live_document or "", editor_user_id=user.id, editor_name=user.full_name))


@app.get("/api/findings", response_model=list[FindingOut], tags=["Audit Findings"])
def list_findings(db: Session = Depends(get_db), user: User = Depends(current_user)):
    findings = db.scalars(select(Finding).order_by(Finding.created_at.desc(), Finding.id.desc())).all()
    return [finding for finding in findings if can_view_finding(user, finding)]


@app.post("/api/findings", response_model=FindingOut, status_code=201, tags=["Audit Findings"])
def create_finding(data: FindingCreate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    explicit_access = require_operation(user, AUDIT_MANAGERS, "finding", "write", data.department_id, db)
    if not explicit_access:
        require_department_write(user, data.department_id, db)
    if not data.assignee_ids:
        raise HTTPException(422, "Assign this finding to at least one active Control Owner or Remediation Owner before publishing")
    validate_finding_links(data, db, user)
    validate_finding_assignee_scope(data, db, user, explicit_access)
    validate_reviewer(data.reviewer_email, db, user.organization_id)
    obj = Finding(**data.model_dump(exclude={"assignee_ids", "risk_ids", "control_ids", "actions"}), organization_id=user.organization_id)
    apply_finding_assignees(obj, data, db)
    apply_finding_links(obj, data)
    apply_finding_actions(obj, data, db, user)
    db.add(obj)
    try:
        db.flush()
        snapshot_finding_document(obj, user, db)
        record_audit(db, user, "create", "finding", obj.id, obj.reference)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A finding with this reference already exists") from exc
    db.refresh(obj)
    return obj


@app.get("/api/findings/{finding_id}", response_model=FindingOut, tags=["Audit Findings"])
def get_finding(finding_id: int, db: Session = Depends(get_db), _user: User = Depends(current_user)):
    obj = db.get(Finding, finding_id)
    if not obj:
        raise HTTPException(404, "Finding not found")
    if not can_view_finding(_user, obj):
        raise HTTPException(403, "This finding is outside your department and assigned records")
    return obj


def can_edit_finding_document(obj: Finding, user: User) -> bool:
    effect = access_grant_effect(user, "finding.write", department_id=obj.department_id, entity_type="finding", entity_id=obj.id)
    if obj.organization_id != user.organization_id or effect == "deny":
        return False
    return effect == "allow" or user.has_any_role(AUDIT_MANAGERS) or (user.has_any_role(FINDING_ASSIGNEES) and (any(item.user_id == user.id for item in obj.assignments) or obj.owner.strip().casefold() == user.full_name.strip().casefold()))


@app.get("/api/findings/{finding_id}/document", tags=["Audit Findings"])
def get_finding_document(finding_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Finding, finding_id)
    if obj is None or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Finding not found")
    if not can_view_finding(user, obj) and not can_edit_finding_document(obj, user):
        raise HTTPException(403, "This finding is not assigned to you")
    latest = db.scalars(select(FindingDocumentVersion).where(FindingDocumentVersion.finding_id == finding_id).order_by(FindingDocumentVersion.version_number.desc())).first()
    return {"finding_id": finding_id, "content": obj.live_document or "", "version": latest.version_number if latest else 0, "updated_at": obj.updated_at}


@app.put("/api/findings/{finding_id}/document", tags=["Audit Findings"])
def update_finding_document(finding_id: int, data: FindingDocumentUpdate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Finding, finding_id)
    if obj is None or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Finding not found")
    explicit_access = require_operation(user, (*AUDIT_MANAGERS, *FINDING_ASSIGNEES), "finding", "write", obj.department_id, db, obj.id)
    if not explicit_access and not can_edit_finding_document(obj, user):
        raise HTTPException(403, "This finding is not assigned to you")
    latest = db.scalars(select(FindingDocumentVersion).where(FindingDocumentVersion.finding_id == finding_id).order_by(FindingDocumentVersion.version_number.desc())).first()
    current_version = latest.version_number if latest else 0
    if data.base_version != current_version:
        raise HTTPException(409, detail={"message": "The document changed in another session", "version": current_version, "content": obj.live_document or ""})
    next_version = current_version
    if data.content != (obj.live_document or ""):
        obj.live_document = data.content
        next_version = current_version + 1
        db.add(FindingDocumentVersion(finding_id=finding_id, version_number=next_version, content=data.content, editor_user_id=user.id, editor_name=user.full_name))
        record_audit(db, user, "document_version_saved", "finding", obj.id, f"{obj.reference} Â· version {next_version}")
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            latest = db.scalars(select(FindingDocumentVersion).where(FindingDocumentVersion.finding_id == finding_id).order_by(FindingDocumentVersion.version_number.desc())).first()
            raise HTTPException(409, detail={"message": "The document changed in another session", "version": latest.version_number if latest else 0, "content": obj.live_document or ""}) from exc
        db.refresh(obj)
    return {"finding_id": finding_id, "content": obj.live_document or "", "version": next_version, "updated_at": obj.updated_at}


@app.get("/api/findings/{finding_id}/document/versions", response_model=list[FindingDocumentVersionOut], tags=["Audit Findings"])
def list_finding_document_versions(finding_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Finding, finding_id)
    if obj is None or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Finding not found")
    if not can_view_finding(user, obj) and not can_edit_finding_document(obj, user):
        raise HTTPException(403, "This finding is not assigned to you")
    return db.scalars(select(FindingDocumentVersion).where(FindingDocumentVersion.finding_id == finding_id).order_by(FindingDocumentVersion.version_number.desc())).all()


@app.put("/api/findings/{finding_id}", response_model=FindingOut, tags=["Audit Findings"])
def update_finding(finding_id: int, data: FindingCreate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Finding, finding_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Finding not found")
    explicit_access = require_operation(user, (*AUDIT_MANAGERS, *FINDING_ASSIGNEES), "finding", "write", obj.department_id, db, obj.id)
    if not explicit_access:
        require_department_write(user, obj.department_id, db)
        require_department_write(user, data.department_id, db)
    else:
        require_valid_department(user, data.department_id, db)
    if not explicit_access and not user.has_any_role(FINDING_ASSIGNEES) and not data.assignee_ids:
        raise HTTPException(422, "Keep at least one active Control Owner or Remediation Owner assigned before publishing this finding")
    if not explicit_access and user.has_any_role(FINDING_ASSIGNEES) and not user.has_any_role(AUDIT_MANAGERS):
        if not any(item.user_id == user.id for item in obj.assignments) and obj.owner.strip().casefold() != user.full_name.strip().casefold():
            raise HTTPException(403, "You can update only findings assigned to you")
        if data.reviewer_email != obj.reviewer_email or data.review_status != obj.review_status or set(data.assignee_ids) != set(obj.assignee_ids):
            raise HTTPException(403, "Assigned owners cannot reassign finding owners, reviewers, or review decisions")
        if {action.owner_user_id for action in data.actions} - set(obj.assignee_ids):
            raise HTTPException(403, "Assigned owners can assign actions only to people already assigned to the finding")
        selected_controls = set(data.control_ids) | ({data.control_id} if data.control_id else set())
        selected_risks = set(data.risk_ids) | ({data.risk_id} if data.risk_id else set())
        if data.severity != obj.severity or selected_controls != set(obj.control_ids) or selected_risks != set(obj.risk_ids) or data.reference != obj.reference or data.title != obj.title or data.description != obj.description:
            raise HTTPException(403, "Assigned owners may update remediation details only")
        if data.status not in ("In Progress", "Remediated"):
            raise HTTPException(422, "Assigned owners may move findings to In Progress or Remediated")
        if data.status == "Remediated" and not obj.reviewer_email:
            raise HTTPException(422, "A reviewer must be assigned before remediation submission")
    validate_finding_links(data, db, user)
    if not user.has_any_role(FINDING_ASSIGNEES) or user.has_any_role(AUDIT_MANAGERS):
        validate_reviewer(data.reviewer_email, db, user.organization_id)
    validate_finding_assignee_scope(data, db, user, explicit_access)
    old_document = obj.live_document or ""
    values = data.model_dump(exclude={"assignee_ids", "risk_ids", "control_ids", "actions"})
    submitting_response = data.status == "Remediated" and (obj.status != "Remediated" or obj.review_status != "Pending Review")
    if submitting_response:
        if not data.reviewer_email:
            raise HTTPException(422, "Assign a reviewer before submitting remediation for approval")
        if data.reviewer_email.casefold() == user.email.casefold():
            raise HTTPException(422, "Assign a different user to review your finding response")
        values["review_status"] = "Pending Review"
        values["review_notes"] = ""
        obj.submitted_by_user_id = user.id
    elif data.status != "Remediated":
        obj.submitted_by_user_id = None
    for key, value in values.items():
        setattr(obj, key, value)
    if not user.has_any_role(FINDING_ASSIGNEES) or user.has_any_role(AUDIT_MANAGERS):
        apply_finding_assignees(obj, data, db)
    apply_finding_links(obj, data)
    apply_finding_actions(obj, data, db, user)
    try:
        db.flush()
        if old_document != (obj.live_document or ""):
            snapshot_finding_document(obj, user, db)
        if submitting_response:
            obj.reviewed_document_version = db.scalar(select(func.max(FindingDocumentVersion.version_number)).where(FindingDocumentVersion.finding_id == obj.id)) or 0
        record_audit(db, user, "update", "finding", obj.id, obj.reference)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A finding with this reference already exists") from exc
    db.refresh(obj)
    return obj


@app.delete("/api/findings/{finding_id}", status_code=204, tags=["Audit Findings"])
def delete_finding(finding_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(SUPER_ADMIN, GRC_MANAGER))):
    obj = db.get(Finding, finding_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Finding not found")
    for evidence in db.scalars(select(Evidence).where(Evidence.finding_id == finding_id)).all():
        evidence.finding_id = None
    record_audit(db, user, "delete", "finding", obj.id, obj.reference)
    db.delete(obj)
    db.commit()


@app.get("/api/evidence", response_model=list[EvidenceOut], tags=["Evidence"])
def list_evidence(db: Session = Depends(get_db), user: User = Depends(current_user)):
    evidence_items = db.scalars(select(Evidence).where(Evidence.organization_id == user.organization_id).order_by(Evidence.uploaded_at.desc(), Evidence.id.desc())).all()
    if user.has_any_role(ORG_WIDE_ROLES):
        return evidence_items
    visible = []
    for item in evidence_items:
        control = db.get(Control, item.control_id) if item.control_id else None
        finding = db.get(Finding, item.finding_id) if item.finding_id else None
        effect = access_grant_effect(user, "evidence.read", department_id=item.department_id, entity_type="evidence", entity_id=item.id)
        write_effect = access_grant_effect(user, "evidence.write", department_id=item.department_id, entity_type="evidence", entity_id=item.id)
        if effect == "allow" or write_effect == "allow" or (effect != "deny" and (can_read_department_record(user, item.department_id, organization_id=item.organization_id) or (control and control_is_assigned_to(control, user)) or (finding and finding_is_assigned_to(finding, user)))):
            visible.append(item)
    return visible


@app.post("/api/evidence", response_model=EvidenceOut, status_code=201, tags=["Evidence"])
async def create_evidence(
    file: UploadFile = File(...),
    title: str = Form(..., min_length=3, max_length=200),
    description: str = Form(""),
    control_id: int | None = Form(None),
    finding_id: int | None = Form(None),
    department_id: int | None = Form(None),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    linked_control = db.get(Control, control_id) if control_id is not None else None
    if control_id is not None and (linked_control is None or linked_control.organization_id != user.organization_id):
        raise HTTPException(404, "Linked control not found")
    linked_finding = db.get(Finding, finding_id) if finding_id is not None else None
    if finding_id is not None and (linked_finding is None or linked_finding.organization_id != user.organization_id):
        raise HTTPException(404, "Linked finding not found")
    linked_department_id = linked_control.department_id if linked_control else (linked_finding.department_id if linked_finding else None)
    if department_id is not None and linked_department_id is not None and department_id != linked_department_id:
        raise HTTPException(422, "Evidence must belong to the same department as its linked record")
    department_id = linked_department_id or department_id
    explicit_access = require_operation(user, (*CONTROL_MANAGERS, *FINDING_ASSIGNEES, CONTROL_PERFORMER, EVIDENCE_CONTRIBUTOR), "evidence", "write", department_id, db)
    if not explicit_access and user.has_any_role(FINDING_ASSIGNEES) and control_id is None and finding_id is None:
        raise HTTPException(400, "Assigned owners must link evidence to an assigned control or finding")
    if not explicit_access and user.has_role(REMEDIATION_OWNER) and not user.has_any_role(CONTROL_MANAGERS) and control_id is not None:
        raise HTTPException(403, "Remediation Owners can link evidence only to findings assigned to them")
    if not explicit_access and control_id is not None and (user.has_role(CONTROL_OWNER) or user.has_responsibility(CONTROL_PERFORMER)) and not user.has_any_role(CONTROL_MANAGERS):
        if not control_is_assigned_to(linked_control, user):
            raise HTTPException(403, "Control Owners and Performers can attach evidence only to controls assigned to them")
    if not explicit_access and linked_finding is not None and user.has_any_role(FINDING_ASSIGNEES) and not user.has_any_role(AUDIT_MANAGERS) and not finding_is_assigned_to(linked_finding, user):
        raise HTTPException(403, "You can attach evidence only to findings assigned to you")
    if control_id is None and finding_id is None and not user.has_any_role(ORG_WIDE_ROLES) and not explicit_access:
        raise HTTPException(400, "Department users must link evidence to a control or finding")
    if not explicit_access:
        require_department_write(user, department_id, db)
    original_filename = (file.filename or "").replace("\\", "/").rsplit("/", 1)[-1][:255]
    extension = Path(original_filename).suffix.lower()
    if extension not in ALLOWED_UPLOAD_EXTENSIONS:
        raise HTTPException(415, "Unsupported file type. Upload PDF, text, CSV, image, Word, Excel, or PowerPoint files.")
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(400, "The selected file is empty")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Evidence files must be 20 MB or smaller")
    stored_name = f"{uuid.uuid4().hex}{extension}"
    file_path = UPLOAD_DIR / stored_name
    file_path.write_bytes(content)
    obj = Evidence(
        organization_id=user.organization_id,
        title=title,
        description=description,
        department_id=department_id,
        original_filename=original_filename,
        stored_name=stored_name,
        media_type=file.content_type or "application/octet-stream",
        size_bytes=len(content),
        control_id=control_id,
        finding_id=finding_id,
    )
    db.add(obj)
    try:
        db.flush()
        record_audit(db, user, "upload", "evidence", obj.id, original_filename)
        db.commit()
    except Exception:
        db.rollback()
        file_path.unlink(missing_ok=True)
        raise
    db.refresh(obj)
    return obj


@app.get("/api/evidence/{evidence_id}", response_model=EvidenceOut, tags=["Evidence"])
def get_evidence(evidence_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Evidence, evidence_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Evidence not found")
    validate_evidence_owner_access(obj, user, db)
    return obj


def validate_evidence_owner_access(obj: Evidence, user: User, db: Session):
    effect = access_grant_effect(user, "evidence.read", department_id=obj.department_id, entity_type="evidence", entity_id=obj.id)
    write_effect = access_grant_effect(user, "evidence.write", department_id=obj.department_id, entity_type="evidence", entity_id=obj.id)
    if obj.organization_id != user.organization_id or effect == "deny":
        raise HTTPException(403, "This evidence is outside your organisation or explicitly denied")
    if effect == "allow" or write_effect == "allow" or can_read_department_record(user, obj.department_id, organization_id=obj.organization_id) or (user.has_responsibility(EVIDENCE_CONTRIBUTOR) and obj.department_id in user_department_ids(user)):
        return
    control = db.get(Control, obj.control_id) if obj.control_id else None
    finding = db.get(Finding, obj.finding_id) if obj.finding_id else None
    control_access = bool(control and control_is_assigned_to(control, user))
    finding_access = bool(finding and finding_is_assigned_to(finding, user))
    if not control_access and not finding_access:
        raise HTTPException(403, "This evidence is outside your department and assigned records")


def finding_is_assigned_to(finding: Finding, user: User) -> bool:
    return any(item.user_id == user.id for item in finding.assignments) or finding.owner.strip().casefold() == user.full_name.strip().casefold()


@app.put("/api/evidence/{evidence_id}", response_model=EvidenceOut, tags=["Evidence"])
def update_evidence(evidence_id: int, data: EvidenceUpdate, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Evidence, evidence_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Evidence not found")
    explicit_access = require_operation(user, (*CONTROL_MANAGERS, *FINDING_ASSIGNEES, CONTROL_PERFORMER, EVIDENCE_CONTRIBUTOR), "evidence", "write", obj.department_id, db, obj.id)
    if not explicit_access:
        validate_evidence_owner_access(obj, user, db)
        require_department_write(user, obj.department_id, db)
    if data.control_id is not None and (db.get(Control, data.control_id) is None or db.get(Control, data.control_id).organization_id != user.organization_id):
        raise HTTPException(404, "Linked control not found")
    linked_control = db.get(Control, data.control_id) if data.control_id is not None else None
    if not explicit_access and data.control_id is not None and (user.has_role(CONTROL_OWNER) or user.has_responsibility(CONTROL_PERFORMER)) and not user.has_any_role(CONTROL_MANAGERS):
        if not control_is_assigned_to(linked_control, user):
            raise HTTPException(403, "Control Owners and Performers can update evidence only for controls assigned to them")
    if data.finding_id is not None and (db.get(Finding, data.finding_id) is None or db.get(Finding, data.finding_id).organization_id != user.organization_id):
        raise HTTPException(404, "Linked finding not found")
    if not explicit_access and data.finding_id is not None and user.has_any_role(FINDING_ASSIGNEES) and not user.has_any_role((*CONTROL_MANAGERS, *AUDIT_MANAGERS)) and not finding_is_assigned_to(db.get(Finding, data.finding_id), user):
        raise HTTPException(403, "You can link evidence only to findings assigned to you")
    if not explicit_access and user.has_role(REMEDIATION_OWNER) and not user.has_any_role(CONTROL_MANAGERS) and data.control_id is not None:
        raise HTTPException(403, "Remediation Owners can link evidence only to findings assigned to them")
    if not explicit_access and user.has_role(REMEDIATION_OWNER) and not user.has_any_role(CONTROL_MANAGERS) and data.finding_id is None:
        raise HTTPException(400, "Remediation evidence must remain linked to an assigned finding")
    linked_finding = db.get(Finding, data.finding_id) if data.finding_id is not None else None
    linked_department_id = linked_control.department_id if linked_control else (linked_finding.department_id if linked_finding else None)
    if data.department_id is not None and linked_department_id is not None and data.department_id != linked_department_id:
        raise HTTPException(422, "Evidence must belong to the same department as its linked record")
    next_department_id = linked_department_id or data.department_id or obj.department_id
    next_explicit = access_grant_effect(user, "evidence.write", department_id=next_department_id, entity_type="evidence", entity_id=obj.id) == "allow"
    if not explicit_access and not next_explicit:
        require_department_write(user, next_department_id, db)
    else:
        require_valid_department(user, next_department_id, db)
    changes = data.model_dump(exclude_unset=True)
    changes["department_id"] = next_department_id
    for key, value in changes.items():
        setattr(obj, key, value)
    record_audit(db, user, "update", "evidence", obj.id, obj.original_filename)
    db.commit()
    db.refresh(obj)
    return obj


def office_token(payload: dict) -> str:
    return jwt.encode(payload, settings.onlyoffice_jwt_secret, algorithm="HS256")


def office_token_data(token: str, purpose: str, evidence_id: int) -> dict:
    try:
        payload = jwt.decode(token, settings.onlyoffice_jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError as error:
        raise HTTPException(401, "Invalid document editor token") from error
    if payload.get("purpose") != purpose or payload.get("evidence_id") != evidence_id:
        raise HTTPException(403, "Document editor token does not match this file")
    return payload


@app.get("/api/evidence/{evidence_id}/editor-config", tags=["Evidence"])
def evidence_editor_config(evidence_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Evidence, evidence_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Evidence not found")
    explicit_access = require_operation(user, (*CONTROL_MANAGERS, *FINDING_ASSIGNEES, EVIDENCE_CONTRIBUTOR), "evidence", "write", obj.department_id, db, obj.id)
    if not explicit_access:
        validate_evidence_owner_access(obj, user, db)
    extension = Path(obj.original_filename).suffix.lower()
    if extension not in OFFICE_EDIT_EXTENSIONS:
        raise HTTPException(415, "The in-app editor supports Word (.docx) and PDF files")
    file_path = UPLOAD_DIR / obj.stored_name
    if not file_path.is_file():
        raise HTTPException(404, "Evidence file is missing from storage")
    digest = hashlib.sha256(file_path.read_bytes()).hexdigest()[:32]
    document_key = f"ev-{obj.id}-{digest}"
    document_token = office_token({"purpose": "editor-file", "evidence_id": obj.id, "exp": int(time.time()) + 86400})
    callback_token = office_token({"purpose": "editor-callback", "evidence_id": obj.id, "document_key": document_key, "user_id": user.id, "exp": int(time.time()) + 86400})
    file_url = f"{settings.app_public_url.rstrip('/')}/api/evidence/{obj.id}/editor-file?token={document_token}"
    callback_url = f"{settings.app_public_url.rstrip('/')}/api/evidence/{obj.id}/editor-callback?token={callback_token}"
    config = {
        "document": {
            "fileType": extension[1:],
            "key": document_key,
            "title": obj.original_filename,
            "url": file_url,
            "permissions": {"edit": True, "download": True, "print": True, "review": True},
        },
        "documentType": "word" if extension == ".docx" else "pdf",
        "editorConfig": {
            "mode": "edit",
            "callbackUrl": callback_url,
            "user": {"id": str(user.id), "name": user.full_name},
            "coEditing": {"mode": "fast", "change": True},
            "customization": {"autosave": True, "forcesave": True, "compactHeader": False},
        },
    }
    config["token"] = office_token(config)
    return {"document_server_url": settings.onlyoffice_public_url.rstrip("/"), "config": config}


@app.get("/api/evidence/{evidence_id}/editor-file", tags=["Evidence"])
def evidence_editor_file(evidence_id: int, token: str, db: Session = Depends(get_db)):
    office_token_data(token, "editor-file", evidence_id)
    obj = db.get(Evidence, evidence_id)
    if not obj:
        raise HTTPException(404, "Evidence not found")
    file_path = UPLOAD_DIR / obj.stored_name
    if not file_path.is_file():
        raise HTTPException(404, "Evidence file is missing from storage")
    media_type = "application/pdf" if Path(obj.original_filename).suffix.lower() == ".pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return FileResponse(file_path, media_type=media_type, filename=obj.original_filename)


@app.post("/api/evidence/{evidence_id}/editor-callback", tags=["Evidence"])
async def evidence_editor_callback(evidence_id: int, request: FastAPIRequest, token: str, db: Session = Depends(get_db)):
    token_payload = office_token_data(token, "editor-callback", evidence_id)
    try:
        body = await request.json()
    except (json.JSONDecodeError, ValueError) as error:
        raise HTTPException(400, "Invalid document editor callback") from error
    status = body.get("status")
    if status not in (2, 6):
        return {"error": 0}
    if body.get("key") != token_payload.get("document_key"):
        raise HTTPException(409, "This editor session is for an older document version")
    remote_url = body.get("url")
    if not remote_url:
        raise HTTPException(400, "The editor did not provide the saved document")
    try:
        with urlopen(Request(remote_url), timeout=45) as remote:
            content = remote.read(MAX_UPLOAD_BYTES + 1)
    except (URLError, TimeoutError, OSError) as error:
        raise HTTPException(502, "Could not retrieve the saved file from the document editor") from error
    if not content or len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "The edited document is empty or exceeds the 20 MB limit")
    obj = db.scalar(select(Evidence).where(Evidence.id == evidence_id).with_for_update())
    if not obj:
        raise HTTPException(404, "Evidence not found")
    current_path = UPLOAD_DIR / obj.stored_name
    if not current_path.is_file():
        raise HTTPException(404, "Evidence file is missing from storage")
    if hashlib.sha256(current_path.read_bytes()).digest() == hashlib.sha256(content).digest():
        return {"error": 0}
    actor = db.get(User, token_payload.get("user_id"))
    editor_id = None
    editor_name = "Document editor"
    editors = body.get("users") or []
    if editors:
        try:
            editor_id = int(editors[-1])
            actor = db.get(User, editor_id) or actor
        except (ValueError, TypeError):
            pass
    if actor:
        editor_id = actor.id
        editor_name = actor.full_name
    extension = Path(obj.original_filename).suffix.lower()
    versions = obj.document_versions
    if not versions:
        db.add(EvidenceDocumentVersion(evidence_id=obj.id, version_number=1, stored_name=obj.stored_name, size_bytes=obj.size_bytes, editor_name="Original upload"))
        next_version = 2
    else:
        next_version = max(version.version_number for version in versions) + 1
    new_name = f"{uuid.uuid4().hex}{extension}"
    new_path = UPLOAD_DIR / new_name
    new_path.write_bytes(content)
    obj.stored_name = new_name
    obj.size_bytes = len(content)
    db.add(EvidenceDocumentVersion(evidence_id=obj.id, version_number=next_version, stored_name=new_name, size_bytes=len(content), editor_user_id=editor_id, editor_name=editor_name))
    record_audit(db, actor, "edit", "evidence_document", obj.id, f"{obj.original_filename} saved as version {next_version}")
    try:
        db.commit()
    except Exception:
        db.rollback()
        new_path.unlink(missing_ok=True)
        raise
    return {"error": 0}


@app.get("/api/evidence/{evidence_id}/versions", tags=["Evidence"])
def evidence_document_versions(evidence_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Evidence, evidence_id)
    if not obj:
        raise HTTPException(404, "Evidence not found")
    validate_evidence_owner_access(obj, user, db)
    versions = list(obj.document_versions)
    if not versions:
        return [{"id": None, "version_number": 1, "editor_name": "Original upload", "created_at": obj.uploaded_at, "current": True}]
    current_id = max(versions, key=lambda item: item.version_number).id
    return [{"id": item.id, "version_number": item.version_number, "editor_name": item.editor_name, "created_at": item.created_at, "current": item.id == current_id} for item in reversed(versions)]


@app.get("/api/evidence/{evidence_id}/versions/{version_id}/download", tags=["Evidence"])
def download_evidence_version(evidence_id: int, version_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Evidence, evidence_id)
    version = db.get(EvidenceDocumentVersion, version_id)
    if not obj or obj.organization_id != user.organization_id or not version or version.evidence_id != evidence_id:
        raise HTTPException(404, "Document version not found")
    validate_evidence_owner_access(obj, user, db)
    path = UPLOAD_DIR / version.stored_name
    if not path.is_file():
        raise HTTPException(404, "Document version is missing from storage")
    return FileResponse(path, media_type=obj.media_type, filename=f"{Path(obj.original_filename).stem}-v{version.version_number}{Path(obj.original_filename).suffix}")


@app.get("/api/evidence/{evidence_id}/download", tags=["Evidence"])
def download_evidence(evidence_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Evidence, evidence_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Evidence not found")
    validate_evidence_owner_access(obj, user, db)
    file_path = UPLOAD_DIR / obj.stored_name
    if not file_path.is_file():
        raise HTTPException(404, "Evidence file is missing from storage")
    record_audit(db, user, "download", "evidence", obj.id, obj.original_filename)
    db.commit()
    return FileResponse(file_path, media_type=obj.media_type, filename=obj.original_filename)


@app.delete("/api/evidence/{evidence_id}", status_code=204, tags=["Evidence"])
def delete_evidence(evidence_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(SUPER_ADMIN, GRC_MANAGER))):
    obj = db.get(Evidence, evidence_id)
    if not obj or obj.organization_id != user.organization_id:
        raise HTTPException(404, "Evidence not found")
    stored_paths = {obj.stored_name, *(version.stored_name for version in obj.document_versions)}
    record_audit(db, user, "delete", "evidence", obj.id, obj.original_filename)
    db.delete(obj)
    db.commit()
    for stored_name in stored_paths:
        (UPLOAD_DIR / stored_name).unlink(missing_ok=True)


@app.get("/api/reports/summary", tags=["Reports"])
def report_summary(department_id: int | None = Query(None), db: Session = Depends(get_db), _user: User = Depends(current_user)):
    validate_report_department(_user, department_id, db)
    require_operation(_user, ALL_ROLES, "report", "read", department_id, db)
    risks = [item for item in db.scalars(select(Risk).where(Risk.organization_id == _user.organization_id)).all() if (department_id is None or item.department_id == department_id) and can_view_report_record(_user, item, "risk")]
    controls = [item for item in db.scalars(select(Control).where(Control.organization_id == _user.organization_id)).all() if (department_id is None or item.department_id == department_id) and can_view_report_record(_user, item, "control")]
    findings = [item for item in db.scalars(select(Finding).where(Finding.organization_id == _user.organization_id)).all() if (department_id is None or item.department_id == department_id) and can_view_report_record(_user, item, "finding")]
    visible_finding_ids = {item.id for item in findings}
    visible_control_ids = {item.id for item in controls}
    evidence_rows = db.scalars(select(Evidence).where(Evidence.organization_id == _user.organization_id)).all()
    if department_id is not None:
        evidence_rows = [item for item in evidence_rows if item.department_id == department_id]
    evidence_count = sum(1 for item in evidence_rows if can_view_report_record(_user, item, "evidence") or item.finding_id in visible_finding_ids or item.control_id in visible_control_ids)
    return {
        "risks": {"total": len(risks), "open": sum(risk.status != "Closed" for risk in risks), "high_or_very_high": sum(risk.inherent_rating in ("High", "Very high") for risk in risks)},
        "controls": {"total": len(controls), "not_assessed": sum(control.assessment_status == "Not Assessed" for control in controls), "in_progress": sum(control.assessment_status == "In Progress" for control in controls), "assessed": sum(control.assessment_status == "Assessed" for control in controls), "effective": sum(control.rating == "Effective" for control in controls), "ineffective": sum(control.rating == "Ineffective" for control in controls)},
        "findings": {"total": len(findings), "open": sum(finding.status == "Open" for finding in findings), "in_progress": sum(finding.status == "In Progress" for finding in findings), "remediated": sum(finding.status == "Remediated" for finding in findings), "closed": sum(finding.status == "Closed" for finding in findings), "overdue": sum(bool(finding.due_date and finding.due_date < date.today() and finding.status not in ("Remediated", "Closed")) for finding in findings)},
        "evidence": {"total": evidence_count},
    }


def safe_csv_cell(value):
    text_value = "" if value is None else str(value)
    if text_value.startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + text_value
    return text_value


@app.get("/api/reports/export", tags=["Reports"])
def export_report(dataset: str, department_id: int | None = Query(None), db: Session = Depends(get_db), user: User = Depends(current_user)):
    validate_report_department(user, department_id, db)
    require_operation(user, ALL_ROLES, "report", "read", department_id, db)
    datasets = {
        "risks": ("risks.csv", ["id", "department_id", "department_name", "title", "description", "category", "owner", "owner_user_id", "likelihood", "impact", "inherent_score", "inherent_rating", "residual_likelihood", "residual_impact", "residual_score", "residual_rating", "reassessment_date", "treatment", "status", "treatment_plan", "acceptance_status", "acceptance_reviewer_email", "acceptance_notes", "created_at"], Risk, Risk.id),
        "controls": ("controls.csv", ["id", "department_id", "department_name", "reference", "title", "description", "objective", "classification", "control_type", "frequency", "owner", "owner_user_id", "assessment_status", "rating", "evidence_description", "assessment_notes", "is_starter", "created_at", "updated_at"], Control, Control.reference),
        "findings": ("findings.csv", ["id", "department_id", "department_name", "reference", "title", "audit_source", "audit_period", "description", "criteria", "cause", "impact", "recommendation", "management_response", "severity", "status", "owner", "due_date", "remediation_plan", "control_ids", "risk_ids", "review_status", "reviewed_document_version", "created_at", "updated_at"], Finding, Finding.reference),
        "evidence": ("evidence.csv", ["id", "department_id", "department_name", "title", "description", "original_filename", "media_type", "size_bytes", "control_id", "finding_id", "uploaded_at"], Evidence, Evidence.id),
    }
    if dataset not in datasets:
        raise HTTPException(400, "Choose risks, controls, findings, or evidence")
    filename, fields, model, order_field = datasets[dataset]
    rows = db.scalars(select(model).where(model.organization_id == user.organization_id).order_by(order_field)).all()
    if department_id is not None:
        rows = [row for row in rows if row.department_id == department_id]
    if dataset == "risks":
        rows = [row for row in rows if can_view_report_record(user, row, "risk")]
    elif dataset == "controls":
        rows = [row for row in rows if can_view_report_record(user, row, "control")]
    elif dataset == "findings":
        rows = [row for row in rows if can_view_report_record(user, row, "finding")]
    else:
        visible_finding_ids = {row.id for row in db.scalars(select(Finding)).all() if can_view_finding(user, row)}
        visible_control_ids = {row.id for row in db.scalars(select(Control)).all() if can_view_control(user, row)}
        rows = [row for row in rows if can_view_report_record(user, row, "evidence") or row.finding_id in visible_finding_ids or row.control_id in visible_control_ids]
    record_audit(db, user, "export", "report", dataset, f"Exported {len(rows)} {dataset} records")
    db.commit()
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(fields)
    department_names = {item.id: item.name for item in db.scalars(select(Department).where(Department.organization_id == user.organization_id)).all()}
    for row in rows:
        writer.writerow([safe_csv_cell(department_names.get(row.department_id, "Organisation-wide") if field == "department_name" else getattr(row, field, None)) for field in fields])
    output.seek(0)
    return StreamingResponse(iter([output.getvalue()]), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/api/reports/audit-pack", response_class=HTMLResponse, tags=["Reports"])
def audit_pack(department_id: int | None = Query(None), db: Session = Depends(get_db), user: User = Depends(current_user)):
    validate_report_department(user, department_id, db)
    require_operation(user, ALL_ROLES, "report", "read", department_id, db)
    department_names = {item.id: item.name for item in db.scalars(select(Department).where(Department.organization_id == user.organization_id)).all()}
    scope_name = department_names.get(department_id, "All available departments") if department_id is not None else "All available departments"
    findings = [item for item in db.scalars(select(Finding).where(Finding.organization_id == user.organization_id).order_by(Finding.reference)).all() if (department_id is None or item.department_id == department_id) and can_view_report_record(user, item, "finding")]
    risks = {risk.id: risk for risk in db.scalars(select(Risk).where(Risk.organization_id == user.organization_id)).all() if (department_id is None or risk.department_id == department_id) and can_view_report_record(user, risk, "risk")}
    controls = {control.id: control for control in db.scalars(select(Control).where(Control.organization_id == user.organization_id)).all() if (department_id is None or control.department_id == department_id) and can_view_report_record(user, control, "control")}
    visible_finding_ids = {item.id for item in findings}
    evidence = [item for item in db.scalars(select(Evidence).where(Evidence.organization_id == user.organization_id).order_by(Evidence.uploaded_at)).all() if (department_id is None or item.department_id == department_id) and (can_view_report_record(user, item, "evidence") or item.finding_id in visible_finding_ids or item.control_id in controls)]
    evidence_by_finding = {}
    for item in evidence:
        if item.finding_id:
            evidence_by_finding.setdefault(item.finding_id, []).append(item)

    def safe(value):
        return escape(str(value or ""), quote=True).replace("\n", "<br>")

    sections = []
    for finding in findings:
        linked_risks = [risks[item_id] for item_id in finding.risk_ids if item_id in risks]
        linked_controls = [controls[item_id] for item_id in finding.control_ids if item_id in controls]
        people = ", ".join(person["full_name"] for person in finding.assignees) or finding.owner or "Unassigned"
        actions = "".join(f"<li><strong>{safe(item.title)}</strong> Â· {safe(item.owner or 'Unassigned')} Â· {safe(item.status)} Â· due {safe(item.due_date or 'not set')}</li>" for item in finding.actions) or "<li>No action items recorded.</li>"
        files = "".join(f'<li><a href="/api/evidence/{item.id}/download">{safe(item.title)} ({safe(item.original_filename)})</a></li>' for item in evidence_by_finding.get(finding.id, [])) or "<li>No evidence attached.</li>"
        versions = "".join(f"<li>Version {item.version_number} Â· {safe(item.editor_name)} Â· {safe(item.created_at)}</li>" for item in finding.document_versions) or "<li>No document versions recorded.</li>"
        sections.append(f"""<article class="finding"><header><div><p class="eyebrow">{safe(finding.reference)} Â· {safe(finding.severity)} Â· {safe(finding.status)}</p><h2>{safe(finding.title)}</h2><p class="muted">{safe(department_names.get(finding.department_id, "Organisation-wide"))}</p></div><span>Due {safe(finding.due_date or 'not set')}</span></header>
<dl><dt>Audit source / period</dt><dd>{safe(finding.audit_source or 'Not recorded')} Â· {safe(finding.audit_period or 'Not recorded')}</dd>
<dt>Auditor observation</dt><dd>{safe(finding.description)}</dd><dt>Criteria</dt><dd>{safe(finding.criteria)}</dd><dt>Cause</dt><dd>{safe(finding.cause)}</dd><dt>Impact</dt><dd>{safe(finding.impact)}</dd><dt>Recommendation</dt><dd>{safe(finding.recommendation)}</dd>
<dt>Management response</dt><dd>{safe(finding.management_response)}</dd><dt>Shared response document</dt><dd>{safe(finding.live_document)}</dd><dt>Remediation plan</dt><dd>{safe(finding.remediation_plan)}</dd>
<dt>Assigned personnel</dt><dd>{safe(people)}</dd><dt>Review</dt><dd>{safe(finding.review_status)} Â· {safe(finding.review_notes)} Â· Signed off against document version {safe(finding.reviewed_document_version or 'not submitted')}</dd>
<dt>Linked risks</dt><dd>{safe('; '.join(f'{item.title} ({item.owner})' for item in linked_risks) or 'None')}</dd><dt>Linked controls</dt><dd>{safe('; '.join(f'{item.reference} Â· {item.title}' for item in linked_controls) or 'None')}</dd></dl>
<h3>Actions</h3><ul>{actions}</ul><h3>Document version history</h3><ul>{versions}</ul><h3>Evidence and source documents</h3><ul>{files}</ul></article>""")
    record_audit(db, user, "export", "report", "audit-pack", f"Generated pack with {len(findings)} findings")
    db.commit()
    summary = f"{len(findings)} findings Â· {sum(item.status == 'Open' for item in findings)} open Â· {sum(item.status == 'Closed' for item in findings)} closed"
    page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Khula Control Point Audit Pack</title><style>
body{{margin:0;background:#eef1f4;color:#202938;font:14px/1.55 Arial,sans-serif}}main{{max-width:1040px;margin:30px auto;padding:0 22px}}.top{{display:flex;justify-content:space-between;align-items:center;gap:20px}}h1{{margin:0;font-size:28px}}.muted,.eyebrow{{color:#68778a}}.eyebrow{{font-size:11px;text-transform:uppercase;letter-spacing:1px}}.finding{{background:#fff;border:1px solid #dce2ea;border-radius:10px;padding:22px;margin:18px 0;break-inside:avoid}}.finding header{{display:flex;justify-content:space-between;gap:20px;border-bottom:1px solid #e5e9ef;padding-bottom:12px}}h2{{margin:3px 0 8px;font-size:22px}}h3{{font-size:15px;margin:18px 0 6px}}dl{{display:grid;grid-template-columns:180px 1fr;gap:8px 14px}}dt{{font-weight:700;color:#536176}}dd{{margin:0;white-space:normal}}a{{color:#236b49}}button{{border:0;border-radius:7px;padding:10px 15px;background:#17212d;color:#fff;cursor:pointer}}@media print{{body{{background:#fff}}main{{margin:0 auto;max-width:none}}button{{display:none}}.finding{{box-shadow:none;border-color:#b9c2ce}}}}@media(max-width:650px){{dl{{grid-template-columns:1fr;gap:2px}}dd{{margin-bottom:10px}}.top{{align-items:flex-start;flex-direction:column}}}}</style></head><body><main><div class="top"><div><p class="eyebrow">Khula Control Point · Assurance and remediation</p><h1>Audit findings pack</h1><p class="muted">Department: {safe(scope_name)}</p><p class="muted">Generated {safe(date.today().isoformat())} · {safe(summary)}</p></div><button onclick="window.print()">Print / Save as PDF</button></div>{''.join(sections) if sections else '<article class="finding">No findings recorded.</article>'}</main></body></html>"""
    return HTMLResponse(page)

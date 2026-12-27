import csv
import io
import uuid
from datetime import date, timedelta
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import current_user, hash_password, require_roles, revoke_user_sessions
from app.audit import record_audit
from app.auth_routes import router as auth_router
from app.db.session import engine, get_db
from app.models import Control, Evidence, Finding, Risk, SystemSetting, User
from app.schemas import ControlCreate, ControlOut, EvidenceOut, EvidenceUpdate, FindingCreate, FindingOut, LoginInput, ReviewDecision, RiskCreate, RiskOut

app = FastAPI(title=settings.app_name, description="Open-source GRC toolkit API", version="0.7.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
UPLOAD_DIR = Path(__file__).resolve().parents[1] / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
ALLOWED_UPLOAD_EXTENSIONS = {".pdf", ".txt", ".csv", ".png", ".jpg", ".jpeg", ".docx", ".xlsx", ".pptx"}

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
            db.add_all([Control(**item, is_starter=True) for item in STARTER_CONTROLS])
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
        user = User(email=email, full_name="Workspace Admin", password_hash=hash_password(password), role="Admin", is_active=True)
        db.add(user)
        db.flush()
        record_audit(db, user, "bootstrap", "user", user.id, "Initial administrator account created")
        db.commit()


@app.get("/")
def root():
    return {"name": "OpenGRC API", "version": "0.6.0", "docs": "/docs"}


@app.get("/api/health")
def health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {"status": "healthy", "database": "connected"}
    except SQLAlchemyError:
        return {"status": "degraded", "database": "unavailable"}


@app.get("/api/risks", response_model=list[RiskOut], tags=["Risk Register"])
def list_risks(db: Session = Depends(get_db), _user: User = Depends(current_user)):
    return db.scalars(select(Risk).order_by(Risk.id.desc())).all()


@app.post("/api/risks", response_model=RiskOut, status_code=201, tags=["Risk Register"])
def create_risk(data: RiskCreate, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin", "Auditor"))):
    obj = Risk(**data.model_dump())
    db.add(obj)
    db.flush()
    record_audit(db, user, "create", "risk", obj.id, obj.title)
    db.commit()
    db.refresh(obj)
    return obj


@app.get("/api/risks/{risk_id}", response_model=RiskOut, tags=["Risk Register"])
def get_risk(risk_id: int, db: Session = Depends(get_db), _user: User = Depends(current_user)):
    obj = db.get(Risk, risk_id)
    if not obj:
        raise HTTPException(404, "Risk not found")
    return obj


@app.put("/api/risks/{risk_id}", response_model=RiskOut, tags=["Risk Register"])
def update_risk(risk_id: int, data: RiskCreate, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin", "Auditor"))):
    obj = db.get(Risk, risk_id)
    if not obj:
        raise HTTPException(404, "Risk not found")
    for key, value in data.model_dump().items():
        setattr(obj, key, value)
    record_audit(db, user, "update", "risk", obj.id, obj.title)
    db.commit()
    db.refresh(obj)
    return obj


@app.delete("/api/risks/{risk_id}", status_code=204, tags=["Risk Register"])
def delete_risk(risk_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin"))):
    obj = db.get(Risk, risk_id)
    if not obj:
        raise HTTPException(404, "Risk not found")
    record_audit(db, user, "delete", "risk", obj.id, obj.title)
    db.delete(obj)
    db.commit()


@app.get("/api/controls", response_model=list[ControlOut], tags=["ITGC Controls"])
def list_controls(db: Session = Depends(get_db), user: User = Depends(current_user)):
    if user.role == "Control Owner":
        return db.scalars(select(Control).where(func.lower(Control.owner) == user.full_name.casefold()).order_by(Control.reference)).all()
    return db.scalars(select(Control).order_by(Control.reference)).all()


def validate_reviewer(reviewer_email: str, db: Session):
    if not reviewer_email:
        return
    reviewer = db.scalar(select(User).where(func.lower(User.email) == reviewer_email.strip().casefold(), User.is_active.is_(True)))
    if reviewer is None or reviewer.role not in ("Admin", "Auditor"):
        raise HTTPException(422, "Choose an active Admin or Auditor as the reviewer")


@app.get("/api/reviewers", tags=["Workflow"])
def list_reviewers(db: Session = Depends(get_db), _user: User = Depends(current_user)):
    reviewers = db.scalars(select(User).where(User.is_active.is_(True), User.role.in_(("Admin", "Auditor"))).order_by(User.full_name)).all()
    return [{"email": reviewer.email, "full_name": reviewer.full_name, "role": reviewer.role} for reviewer in reviewers]


@app.get("/api/tasks", tags=["Workflow"])
def list_tasks(db: Session = Depends(get_db), user: User = Depends(current_user)):
    today = date.today()
    reminder_date = today + timedelta(days=7)
    tasks = []

    def add_task(entity, record, kind, title, assignee, due_date):
        tasks.append({
            "id": f"{entity}:{record.id}:{kind}", "entity": entity, "entity_id": record.id,
            "reference": record.reference, "title": title, "kind": kind, "assignee": assignee,
            "due_date": due_date.isoformat() if due_date else None,
            "overdue": bool(due_date and due_date < today),
            "reminder": bool(due_date and due_date <= reminder_date),
        })

    owner_name = user.full_name.strip().casefold()
    controls = db.scalars(select(Control).order_by(Control.due_date, Control.reference)).all()
    for control in controls:
        if control.owner.strip().casefold() == owner_name and control.assessment_status != "Assessed" and control.review_status != "Pending Review":
            add_task("control", control, "assessment", "Complete control assessment", control.owner, control.due_date)
        if control.review_status == "Pending Review" and (user.role == "Admin" or control.reviewer_email.casefold() == user.email.casefold()):
            add_task("control", control, "review", "Review control assessment", user.full_name, control.due_date)

    findings = db.scalars(select(Finding).order_by(Finding.due_date, Finding.reference)).all()
    for finding in findings:
        if finding.owner.strip().casefold() == owner_name and finding.status not in ("Remediated", "Closed") and finding.review_status != "Pending Review":
            add_task("finding", finding, "remediation", "Complete finding remediation", finding.owner, finding.due_date)
        if finding.review_status == "Pending Review" and (user.role == "Admin" or finding.reviewer_email.casefold() == user.email.casefold()):
            add_task("finding", finding, "review", "Review finding remediation", user.full_name, finding.due_date)

    tasks.sort(key=lambda item: (not item["overdue"], item["due_date"] or "9999-12-31", item["reference"]))
    return {"items": tasks, "overdue": sum(task["overdue"] for task in tasks), "reminders": sum(task["reminder"] for task in tasks), "pending_reviews": sum(task["kind"] == "review" for task in tasks)}


@app.post("/api/workflow/{entity}/{record_id}/decision", tags=["Workflow"])
def decide_review(entity: str, record_id: int, data: ReviewDecision, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin", "Auditor"))):
    model = Control if entity == "control" else Finding if entity == "finding" else None
    if model is None:
        raise HTTPException(404, "Workflow item not found")
    record = db.get(model, record_id)
    if record is None:
        raise HTTPException(404, "Workflow item not found")
    if record.review_status != "Pending Review":
        raise HTTPException(409, "This item is not waiting for review")
    if user.role != "Admin" and record.reviewer_email.casefold() != user.email.casefold():
        raise HTTPException(403, "Only the assigned reviewer or an Admin can decide this review")
    record.review_status = data.decision
    record.review_notes = data.notes
    if data.decision == "Changes Requested":
        if entity == "control":
            record.assessment_status = "In Progress"
            record.rating = None
        else:
            record.status = "In Progress"
    elif entity == "finding":
        record.status = "Closed"
    record_audit(db, user, data.decision.lower().replace(" ", "_"), f"{entity}_review", record.id, data.notes or record.reference)
    db.commit()
    return {"id": record.id, "review_status": record.review_status, "status": getattr(record, "assessment_status", getattr(record, "status", ""))}


@app.post("/api/controls", response_model=ControlOut, status_code=201, tags=["ITGC Controls"])
def create_control(data: ControlCreate, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin", "Auditor"))):
    validate_reviewer(data.reviewer_email, db)
    obj = Control(**data.model_dump(), is_starter=False)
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
    if not obj:
        raise HTTPException(404, "Control not found")
    if _user.role == "Control Owner" and obj.owner.strip().casefold() != _user.full_name.strip().casefold():
        raise HTTPException(403, "Control Owners can view only controls assigned to them")
    return obj


@app.put("/api/controls/{control_id}", response_model=ControlOut, tags=["ITGC Controls"])
def update_control(control_id: int, data: ControlCreate, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin", "Auditor", "Control Owner"))):
    obj = db.get(Control, control_id)
    if not obj:
        raise HTTPException(404, "Control not found")
    if user.role == "Control Owner" and obj.owner.strip().casefold() != user.full_name.strip().casefold():
        raise HTTPException(403, "Control Owners can update only controls assigned to them")
    if user.role == "Control Owner" and data.owner.strip().casefold() != user.full_name.strip().casefold():
        raise HTTPException(403, "Control Owners cannot reassign control ownership")
    if user.role == "Control Owner":
        if data.reviewer_email != obj.reviewer_email or data.review_status != obj.review_status:
            raise HTTPException(403, "Control Owners cannot change reviewer assignments or review decisions")
    else:
        validate_reviewer(data.reviewer_email, db)
    values = data.model_dump()
    if user.role == "Control Owner" and data.assessment_status == "Assessed":
        if not obj.reviewer_email:
            raise HTTPException(422, "An Admin or Auditor must assign a reviewer before assessment submission")
        values["review_status"] = "Pending Review"
        values["review_notes"] = ""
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
def delete_control(control_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin"))):
    obj = db.get(Control, control_id)
    if not obj:
        raise HTTPException(404, "Control not found")
    record_audit(db, user, "delete", "control", obj.id, obj.reference)
    db.delete(obj)
    db.commit()


def validate_finding_links(data: FindingCreate, db: Session):
    if data.control_id is not None and db.get(Control, data.control_id) is None:
        raise HTTPException(404, "Linked control not found")
    if data.risk_id is not None and db.get(Risk, data.risk_id) is None:
        raise HTTPException(404, "Linked risk not found")


@app.get("/api/findings", response_model=list[FindingOut], tags=["Audit Findings"])
def list_findings(db: Session = Depends(get_db), user: User = Depends(current_user)):
    if user.role == "Control Owner":
        return db.scalars(select(Finding).where(func.lower(Finding.owner) == user.full_name.casefold()).order_by(Finding.created_at.desc(), Finding.id.desc())).all()
    return db.scalars(select(Finding).order_by(Finding.created_at.desc(), Finding.id.desc())).all()


@app.post("/api/findings", response_model=FindingOut, status_code=201, tags=["Audit Findings"])
def create_finding(data: FindingCreate, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin", "Auditor"))):
    validate_finding_links(data, db)
    validate_reviewer(data.reviewer_email, db)
    obj = Finding(**data.model_dump())
    db.add(obj)
    try:
        db.flush()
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
    return obj


@app.put("/api/findings/{finding_id}", response_model=FindingOut, tags=["Audit Findings"])
def update_finding(finding_id: int, data: FindingCreate, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin", "Auditor", "Control Owner"))):
    obj = db.get(Finding, finding_id)
    if not obj:
        raise HTTPException(404, "Finding not found")
    if user.role == "Control Owner":
        if obj.owner.strip().casefold() != user.full_name.strip().casefold():
            raise HTTPException(403, "Control Owners can update only findings assigned to them")
        if data.owner.strip().casefold() != user.full_name.strip().casefold() or data.reviewer_email != obj.reviewer_email or data.review_status != obj.review_status:
            raise HTTPException(403, "Control Owners cannot reassign owners, reviewers, or review decisions")
        if data.severity != obj.severity or data.control_id != obj.control_id or data.risk_id != obj.risk_id or data.reference != obj.reference:
            raise HTTPException(403, "Control Owners may update remediation details only")
        if data.status not in ("In Progress", "Remediated"):
            raise HTTPException(422, "Control Owners may move findings to In Progress or Remediated")
        if data.status == "Remediated" and not obj.reviewer_email:
            raise HTTPException(422, "An Admin or Auditor must assign a reviewer before remediation submission")
    validate_finding_links(data, db)
    if user.role != "Control Owner":
        validate_reviewer(data.reviewer_email, db)
    values = data.model_dump()
    if user.role == "Control Owner" and data.status == "Remediated":
        values["review_status"] = "Pending Review"
        values["review_notes"] = ""
    for key, value in values.items():
        setattr(obj, key, value)
    try:
        record_audit(db, user, "update", "finding", obj.id, obj.reference)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A finding with this reference already exists") from exc
    db.refresh(obj)
    return obj


@app.delete("/api/findings/{finding_id}", status_code=204, tags=["Audit Findings"])
def delete_finding(finding_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin"))):
    obj = db.get(Finding, finding_id)
    if not obj:
        raise HTTPException(404, "Finding not found")
    for evidence in db.scalars(select(Evidence).where(Evidence.finding_id == finding_id)).all():
        evidence.finding_id = None
    record_audit(db, user, "delete", "finding", obj.id, obj.reference)
    db.delete(obj)
    db.commit()


@app.get("/api/evidence", response_model=list[EvidenceOut], tags=["Evidence"])
def list_evidence(db: Session = Depends(get_db), user: User = Depends(current_user)):
    if user.role == "Control Owner":
        owned_control_ids = select(Control.id).where(func.lower(Control.owner) == user.full_name.casefold())
        return db.scalars(select(Evidence).where(Evidence.control_id.in_(owned_control_ids)).order_by(Evidence.uploaded_at.desc(), Evidence.id.desc())).all()
    return db.scalars(select(Evidence).order_by(Evidence.uploaded_at.desc(), Evidence.id.desc())).all()


@app.post("/api/evidence", response_model=EvidenceOut, status_code=201, tags=["Evidence"])
async def create_evidence(
    file: UploadFile = File(...),
    title: str = Form(..., min_length=3, max_length=200),
    description: str = Form(""),
    control_id: int | None = Form(None),
    finding_id: int | None = Form(None),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("Admin", "Auditor", "Control Owner")),
):
    if control_id is not None and db.get(Control, control_id) is None:
        raise HTTPException(404, "Linked control not found")
    if user.role == "Control Owner" and control_id is None:
        raise HTTPException(400, "Control Owners must link evidence to an assigned control")
    if control_id is not None and user.role == "Control Owner":
        linked_control = db.get(Control, control_id)
        if linked_control.owner.strip().casefold() != user.full_name.strip().casefold():
            raise HTTPException(403, "Control Owners can attach evidence only to controls assigned to them")
    if finding_id is not None and db.get(Finding, finding_id) is None:
        raise HTTPException(404, "Linked finding not found")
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
        title=title,
        description=description,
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
    if not obj:
        raise HTTPException(404, "Evidence not found")
    validate_evidence_owner_access(obj, user, db)
    return obj


def validate_evidence_owner_access(obj: Evidence, user: User, db: Session):
    if user.role == "Control Owner":
        control = db.get(Control, obj.control_id) if obj.control_id else None
        if control is None or control.owner.strip().casefold() != user.full_name.strip().casefold():
            raise HTTPException(403, "Control Owners can access only evidence linked to their controls")


@app.put("/api/evidence/{evidence_id}", response_model=EvidenceOut, tags=["Evidence"])
def update_evidence(evidence_id: int, data: EvidenceUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin", "Auditor", "Control Owner"))):
    obj = db.get(Evidence, evidence_id)
    if not obj:
        raise HTTPException(404, "Evidence not found")
    validate_evidence_owner_access(obj, user, db)
    if data.control_id is not None and db.get(Control, data.control_id) is None:
        raise HTTPException(404, "Linked control not found")
    if data.control_id is not None and user.role == "Control Owner":
        linked_control = db.get(Control, data.control_id)
        if linked_control.owner.strip().casefold() != user.full_name.strip().casefold():
            raise HTTPException(403, "Control Owners can update evidence only for controls assigned to them")
    if data.finding_id is not None and db.get(Finding, data.finding_id) is None:
        raise HTTPException(404, "Linked finding not found")
    for key, value in data.model_dump().items():
        setattr(obj, key, value)
    record_audit(db, user, "update", "evidence", obj.id, obj.original_filename)
    db.commit()
    db.refresh(obj)
    return obj


@app.get("/api/evidence/{evidence_id}/download", tags=["Evidence"])
def download_evidence(evidence_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    obj = db.get(Evidence, evidence_id)
    if not obj:
        raise HTTPException(404, "Evidence not found")
    validate_evidence_owner_access(obj, user, db)
    file_path = UPLOAD_DIR / obj.stored_name
    if not file_path.is_file():
        raise HTTPException(404, "Evidence file is missing from storage")
    record_audit(db, user, "download", "evidence", obj.id, obj.original_filename)
    db.commit()
    return FileResponse(file_path, media_type=obj.media_type, filename=obj.original_filename)


@app.delete("/api/evidence/{evidence_id}", status_code=204, tags=["Evidence"])
def delete_evidence(evidence_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles("Admin"))):
    obj = db.get(Evidence, evidence_id)
    if not obj:
        raise HTTPException(404, "Evidence not found")
    file_path = UPLOAD_DIR / obj.stored_name
    record_audit(db, user, "delete", "evidence", obj.id, obj.original_filename)
    db.delete(obj)
    db.commit()
    file_path.unlink(missing_ok=True)


@app.get("/api/reports/summary", tags=["Reports"])
def report_summary(db: Session = Depends(get_db), _user: User = Depends(current_user)):
    risks = db.scalars(select(Risk)).all()
    controls = db.scalars(select(Control)).all()
    findings = db.scalars(select(Finding)).all()
    evidence_count = db.scalar(select(func.count(Evidence.id))) or 0
    return {
        "risks": {"total": len(risks), "open": sum(risk.status != "Closed" for risk in risks), "high_or_critical": sum(risk.inherent_rating in ("High", "Critical") for risk in risks)},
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
def export_report(dataset: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    datasets = {
        "risks": ("risks.csv", ["id", "title", "description", "category", "owner", "likelihood", "impact", "inherent_score", "inherent_rating", "treatment", "status", "treatment_plan", "created_at"], Risk, Risk.id),
        "controls": ("controls.csv", ["id", "reference", "title", "description", "objective", "classification", "control_type", "frequency", "owner", "assessment_status", "rating", "evidence_description", "assessment_notes", "is_starter", "created_at", "updated_at"], Control, Control.reference),
        "findings": ("findings.csv", ["id", "reference", "title", "description", "severity", "status", "owner", "due_date", "remediation_plan", "control_id", "risk_id", "created_at", "updated_at"], Finding, Finding.reference),
        "evidence": ("evidence.csv", ["id", "title", "description", "original_filename", "media_type", "size_bytes", "control_id", "finding_id", "uploaded_at"], Evidence, Evidence.id),
    }
    if dataset not in datasets:
        raise HTTPException(400, "Choose risks, controls, findings, or evidence")
    filename, fields, model, order_field = datasets[dataset]
    rows = db.scalars(select(model).order_by(order_field)).all()
    record_audit(db, user, "export", "report", dataset, f"Exported {len(rows)} {dataset} records")
    db.commit()
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(fields)
    for row in rows:
        writer.writerow([safe_csv_cell(getattr(row, field, None)) for field in fields])
    output.seek(0)
    return StreamingResponse(iter([output.getvalue()]), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{filename}"'})

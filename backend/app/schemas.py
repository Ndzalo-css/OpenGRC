import re
from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

Category = Literal["Access Management", "Data Protection", "Infrastructure", "Third-Party", "Operations", "Governance", "Other"]
Treatment = Literal["Mitigate", "Accept", "Transfer", "Avoid"]
Status = Literal["Open", "In Progress", "Closed"]
ControlClassification = Literal["Access Management", "Change Management", "IT Operations", "Backup & Recovery", "Security Operations"]
ControlType = Literal["Preventive", "Detective", "Corrective"]
Frequency = Literal["Daily", "Weekly", "Monthly", "Quarterly", "Annual"]
AssessmentStatus = Literal["Not Assessed", "In Progress", "Assessed"]
ControlRating = Literal["Effective", "Partially Effective", "Ineffective"]
ReviewStatus = Literal["Not Submitted", "Pending Review", "Approved", "Changes Requested"]


class RiskMilestoneIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    owner_user_id: int | None = None
    owner: str = ""
    due_date: date | None = None
    status: Literal["Open", "In Progress", "Complete"] = "Open"

    @model_validator(mode="after")
    def milestone_owner_and_date(self):
        if self.owner_user_id is None or self.due_date is None:
            raise ValueError("Each treatment milestone needs an owner and a due date")
        return self


class RiskMilestoneOut(BaseModel):
    id: int
    title: str
    owner_user_id: int | None = None
    owner: str = ""
    due_date: date | None = None
    status: Literal["Open", "In Progress", "Complete"]
    model_config = ConfigDict(from_attributes=True)


class RiskMilestoneStatusUpdate(BaseModel):
    status: Literal["Open", "In Progress", "Complete"]


class RiskReassessmentCreate(BaseModel):
    residual_likelihood: int = Field(ge=1, le=5)
    residual_impact: int = Field(ge=1, le=5)
    notes: str = Field(min_length=10, max_length=10000)
    next_reassessment_date: date


class RiskReassessmentOut(BaseModel):
    id: int
    user_id: int
    assessed_by: str
    assessed_on: date
    residual_likelihood: int
    residual_impact: int
    notes: str
    next_reassessment_date: date
    created_at: datetime | None = None


class RiskCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    category: Category
    likelihood: int = Field(ge=1, le=5)
    impact: int = Field(ge=1, le=5)
    owner: str = Field(default="", max_length=120)
    owner_user_id: int | None = None
    department_id: int | None = None
    treatment: Treatment = "Mitigate"
    treatment_plan: str = ""
    implementation_date: date | None = None
    status: Status = "Open"
    residual_likelihood: int | None = Field(default=None, ge=1, le=5)
    residual_impact: int | None = Field(default=None, ge=1, le=5)
    reassessment_date: date | None = None
    acceptance_status: Literal["Not Required", "Pending Review", "Approved", "Rejected"] = "Not Required"
    acceptance_reviewer_email: str = Field(default="", max_length=254)
    acceptance_notes: str = ""
    milestones: list["RiskMilestoneIn"] = Field(default_factory=list)

    @model_validator(mode="after")
    def residual_score_pair(self):
        if (self.residual_likelihood is None) != (self.residual_impact is None):
            raise ValueError("Enter both residual likelihood and residual impact")
        return self


class RiskOut(RiskCreate):
    id: int
    created_at: datetime | None = None
    inherent_score: int
    inherent_rating: str
    residual_score: int | None = None
    residual_rating: str | None = None
    milestones: list[RiskMilestoneOut] = Field(default_factory=list)
    model_config = ConfigDict(from_attributes=True)


class ControlCreate(BaseModel):
    reference: str = Field(min_length=3, max_length=20, pattern=r"^[A-Z]{2,5}-\d{3,}$")
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    objective: str = ""
    owner: str = Field(default="", max_length=120)
    owner_user_id: int | None = None
    performer_user_ids: list[int] = Field(default_factory=list)
    department_id: int | None = None
    classification: ControlClassification
    control_type: ControlType = "Preventive"
    frequency: Frequency = "Quarterly"
    assessment_status: AssessmentStatus = "Not Assessed"
    rating: ControlRating | None = None
    due_date: date | None = None
    review_status: ReviewStatus = "Not Submitted"
    reviewer_email: str = Field(default="", max_length=254)
    review_notes: str = ""
    evidence_description: str = ""
    assessment_notes: str = ""

    @model_validator(mode="after")
    def rating_requires_assessment(self):
        if self.rating and self.assessment_status != "Assessed":
            raise ValueError("A control rating can only be set when assessment status is Assessed")
        if self.assessment_status == "Assessed" and not self.rating:
            raise ValueError("An effectiveness rating is required when assessment status is Assessed")
        return self


class ControlOut(ControlCreate):
    id: int
    performer_names: list[str] = Field(default_factory=list)
    is_starter: bool = False
    created_at: datetime | None = None
    updated_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


FindingSeverity = Literal["Low", "Medium", "High", "Critical"]
FindingStatus = Literal["Open", "In Progress", "Remediated", "Closed"]


class FindingActionIn(BaseModel):
    id: int | None = None
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    owner_user_id: int | None = None
    owner: str = ""
    due_date: date | None = None
    status: Literal["Open", "In Progress", "Complete"] = "Open"

    @model_validator(mode="after")
    def action_owner_and_date(self):
        if self.owner_user_id is None or self.due_date is None:
            raise ValueError("Each remediation action needs an owner and a due date")
        return self


class FindingActionOut(BaseModel):
    id: int
    title: str
    description: str = ""
    owner_user_id: int | None = None
    owner: str = ""
    due_date: date | None = None
    status: Literal["Open", "In Progress", "Complete"]
    model_config = ConfigDict(from_attributes=True)


class FindingCreate(BaseModel):
    reference: str = Field(min_length=6, max_length=20, pattern=r"^AF-\d{3,}$")
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    live_document: str = Field(default="", max_length=1000000)
    audit_source: str = Field(default="", max_length=200)
    audit_period: str = Field(default="", max_length=100)
    criteria: str = ""
    cause: str = ""
    impact: str = ""
    recommendation: str = ""
    management_response: str = ""
    department_id: int | None = None
    severity: FindingSeverity = "Medium"
    status: FindingStatus = "Open"
    owner: str = Field(default="", max_length=120)
    remediation_plan: str = ""
    due_date: date | None = None
    review_status: ReviewStatus = "Not Submitted"
    reviewer_email: str = Field(default="", max_length=254)
    review_notes: str = ""
    control_id: int | None = None
    risk_id: int | None = None
    risk_ids: list[int] = Field(default_factory=list, max_length=100)
    control_ids: list[int] = Field(default_factory=list, max_length=100)
    assignee_ids: list[int] = Field(default_factory=list, max_length=100)
    actions: list["FindingActionIn"] = Field(default_factory=list, max_length=100)


class FindingOut(FindingCreate):
    id: int
    reviewed_document_version: int | None = None
    assignees: list[dict] = Field(default_factory=list)
    actions: list[FindingActionOut] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


class FindingDocumentUpdate(BaseModel):
    content: str = Field(max_length=1000000)
    base_version: int = Field(ge=0)


class FindingDocumentVersionOut(BaseModel):
    id: int
    version_number: int
    content: str
    editor_user_id: int | None = None
    editor_name: str
    created_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


class ReviewDecision(BaseModel):
    decision: Literal["Approved", "Changes Requested"]
    notes: str = Field(default="", max_length=5000)


class EvidenceUpdate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    control_id: int | None = None
    finding_id: int | None = None
    department_id: int | None = None


class EvidenceOut(BaseModel):
    id: int
    title: str
    description: str
    original_filename: str
    media_type: str
    size_bytes: int
    control_id: int | None = None
    finding_id: int | None = None
    department_id: int | None = None
    uploaded_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


UserRole = Literal[
    "Super Administrator",
    "GRC Manager",
    "Department Manager",
    "GRC Officer",
    "Contributor / Owner",
    "Auditor",
    "Viewer",
]
UserResponsibility = Literal["Control Owner", "Risk Owner", "Control Performer", "Remediation Owner", "Evidence Contributor"]


class LoginInput(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @model_validator(mode="after")
    def normalize_email(self):
        self.email = self.email.strip().casefold()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", self.email):
            raise ValueError("Enter a valid email address")
        return self


class UserCreate(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    first_name: str | None = Field(default=None, min_length=1, max_length=60)
    last_name: str | None = Field(default=None, max_length=60)
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    job_title: str | None = Field(default=None, max_length=120)
    department: str | None = Field(default=None, max_length=120)
    employee_id: str | None = Field(default=None, max_length=40)
    phone: str | None = Field(default=None, max_length=40)
    office_location: str | None = Field(default=None, max_length=120)
    manager_user_id: int | None = None
    department_ids: list[int] = Field(default_factory=list)
    role: UserRole | None = None
    roles: list[UserRole] = Field(default_factory=list)
    responsibilities: list[UserResponsibility] = Field(default_factory=list)
    password: str = Field(min_length=12, max_length=128)

    @model_validator(mode="after")
    def normalize_email(self):
        self.email = self.email.strip().casefold()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", self.email):
            raise ValueError("Enter a valid email address")
        self.roles = list(dict.fromkeys(self.roles or ([self.role] if self.role else [])))
        if not self.roles:
            raise ValueError("Select at least one system role")
        self.responsibilities = list(dict.fromkeys(self.responsibilities))
        if self.responsibilities and "Contributor / Owner" not in self.roles:
            raise ValueError("Responsibilities can be assigned only with the Contributor / Owner system role")
        self.role = self.role or self.roles[0]
        if self.first_name is None and self.full_name:
            parts = self.full_name.strip().split(maxsplit=1)
            self.first_name = parts[0]
            self.last_name = parts[1] if len(parts) > 1 else ""
        self.first_name = (self.first_name or "").strip()
        self.last_name = (self.last_name or "").strip()
        if not self.first_name or not self.last_name and not self.full_name:
            raise ValueError("Enter a first name and last name")
        self.full_name = f"{self.first_name} {self.last_name}".strip()
        return self


class UserUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=60)
    last_name: str | None = Field(default=None, max_length=60)
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    job_title: str | None = Field(default=None, max_length=120)
    department: str | None = Field(default=None, max_length=120)
    employee_id: str | None = Field(default=None, max_length=40)
    phone: str | None = Field(default=None, max_length=40)
    office_location: str | None = Field(default=None, max_length=120)
    manager_user_id: int | None = None
    department_ids: list[int] | None = None
    role: UserRole | None = None
    roles: list[UserRole] | None = Field(default=None, min_length=1)
    responsibilities: list[UserResponsibility] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=12, max_length=128)


class UserOut(BaseModel):
    id: int
    organization_id: int
    email: str
    first_name: str
    last_name: str
    full_name: str
    job_title: str | None = None
    department: str | None = None
    employee_id: str | None = None
    phone: str | None = None
    office_location: str | None = None
    manager_user_id: int | None = None
    department_ids: list[int] = Field(default_factory=list)
    departments: list[dict[str, object]] = Field(default_factory=list)
    role: UserRole
    roles: list[UserRole] = Field(default_factory=list)
    responsibilities: list[UserResponsibility] = Field(default_factory=list)
    is_active: bool
    created_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="before")
    @classmethod
    def expose_effective_roles(cls, value):
        if isinstance(value, dict):
            value = dict(value)
            value.setdefault("roles", value.get("role") and [value["role"]] or [])
        elif hasattr(value, "effective_roles"):
            return {
                "id": value.id, "email": value.email, "first_name": value.first_name, "last_name": value.last_name, "full_name": value.full_name,
                "organization_id": value.organization_id,
                "job_title": value.job_title, "department": value.department,
                "employee_id": value.employee_id, "phone": value.phone,
                "office_location": value.office_location, "manager_user_id": value.manager_user_id,
                "department_ids": [department.id for department in value.departments],
                "departments": [{"id": department.id, "name": department.name, "code": department.code} for department in value.departments],
                "role": value.role, "roles": value.effective_roles, "responsibilities": value.effective_responsibilities,
                "is_active": value.is_active, "created_at": value.created_at,
            }
        return value


class DepartmentCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    code: str = Field(min_length=2, max_length=20, pattern=r"^[A-Z0-9_-]+$")
    description: str = ""
    manager_user_id: int | None = None
    member_user_ids: list[int] = Field(default_factory=list)
    is_active: bool = True

    @model_validator(mode="after")
    def normalize_fields(self):
        self.name = self.name.strip()
        self.code = self.code.strip().upper()
        return self


class DepartmentOut(DepartmentCreate):
    id: int
    organization_id: int
    member_count: int = 0
    model_config = ConfigDict(from_attributes=True)


class OrganizationUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    code: str = Field(min_length=2, max_length=30, pattern=r"^[A-Z0-9_-]+$")
    legal_name: str = Field(default="", max_length=200)
    description: str = ""

    @model_validator(mode="after")
    def normalize_fields(self):
        self.name = self.name.strip()
        self.code = self.code.strip().upper()
        self.legal_name = self.legal_name.strip()
        return self


class OrganizationOut(OrganizationUpdate):
    id: int
    is_active: bool
    created_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


AccessPermission = Literal["risk.read", "risk.write", "control.read", "control.write", "finding.read", "finding.write", "evidence.read", "evidence.write", "report.read"]
AccessScope = Literal["organization", "department", "record"]
AccessEffect = Literal["allow", "deny"]


class AccessGrantCreate(BaseModel):
    user_id: int
    permission: AccessPermission
    scope_type: AccessScope
    department_id: int | None = None
    entity_type: Literal["risk", "control", "finding", "evidence"] | None = None
    entity_id: int | None = Field(default=None, gt=0)
    effect: AccessEffect = "allow"
    reason: str = Field(default="", max_length=1000)
    expires_at: datetime | None = None

    @model_validator(mode="after")
    def check_scope(self):
        if self.scope_type == "organization" and (self.department_id is not None or self.entity_type is not None or self.entity_id is not None):
            raise ValueError("Organization scope does not accept a department or record")
        if self.scope_type == "department" and (self.department_id is None or self.entity_type is not None or self.entity_id is not None):
            raise ValueError("Department scope requires only a department")
        if self.scope_type == "record" and (self.department_id is not None or self.entity_type is None or self.entity_id is None):
            raise ValueError("Record scope requires a record type and ID")
        return self


class AccessGrantOut(AccessGrantCreate):
    id: int
    organization_id: int
    granted_by_user_id: int | None = None
    created_at: datetime | None = None
    user_name: str = ""
    model_config = ConfigDict(from_attributes=True)


class SettingsUpdate(BaseModel):
    workspace_name: str = Field(min_length=2, max_length=120)
    email_reminders_enabled: bool = False
    reminder_days: int = Field(default=7, ge=1, le=30)


class AuditLogOut(BaseModel):
    id: int
    actor_email: str
    action: str
    entity: str
    entity_id: str
    details: str
    created_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)

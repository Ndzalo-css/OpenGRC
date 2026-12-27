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


class RiskCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    category: Category
    likelihood: int = Field(ge=1, le=5)
    impact: int = Field(ge=1, le=5)
    owner: str = Field(default="", max_length=120)
    treatment: Treatment = "Mitigate"
    treatment_plan: str = ""
    status: Status = "Open"


class RiskOut(RiskCreate):
    id: int
    created_at: datetime | None = None
    inherent_score: int
    inherent_rating: str
    model_config = ConfigDict(from_attributes=True)


class ControlCreate(BaseModel):
    reference: str = Field(min_length=3, max_length=20, pattern=r"^[A-Z]{2,5}-\d{3,}$")
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    objective: str = ""
    owner: str = Field(default="", max_length=120)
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
    is_starter: bool = False
    created_at: datetime | None = None
    updated_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


FindingSeverity = Literal["Low", "Medium", "High", "Critical"]
FindingStatus = Literal["Open", "In Progress", "Remediated", "Closed"]


class FindingCreate(BaseModel):
    reference: str = Field(min_length=6, max_length=20, pattern=r"^AF-\d{3,}$")
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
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


class FindingOut(FindingCreate):
    id: int
    created_at: datetime | None = None
    updated_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


class ReviewDecision(BaseModel):
    decision: Literal["Approved", "Changes Requested"]
    notes: str = Field(default="", max_length=5000)


class EvidenceUpdate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    control_id: int | None = None
    finding_id: int | None = None


class EvidenceOut(BaseModel):
    id: int
    title: str
    description: str
    original_filename: str
    media_type: str
    size_bytes: int
    control_id: int | None = None
    finding_id: int | None = None
    uploaded_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


UserRole = Literal["Admin", "Auditor", "Control Owner", "Viewer"]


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
    full_name: str = Field(min_length=2, max_length=120)
    role: UserRole = "Viewer"
    password: str = Field(min_length=12, max_length=128)

    @model_validator(mode="after")
    def normalize_email(self):
        self.email = self.email.strip().casefold()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", self.email):
            raise ValueError("Enter a valid email address")
        return self


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: UserRole | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=12, max_length=128)


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: UserRole
    is_active: bool
    created_at: datetime | None = None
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

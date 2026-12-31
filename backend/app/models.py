from sqlalchemy import JSON, Boolean, Column, Date, DateTime, ForeignKey, Integer, String, Table, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.session import Base


user_departments = Table(
    "user_departments",
    Base.metadata,
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("department_id", ForeignKey("departments.id", ondelete="CASCADE"), primary_key=True),
)

control_performers = Table(
    "control_performers",
    Base.metadata,
    Column("control_id", ForeignKey("controls.id", ondelete="CASCADE"), primary_key=True),
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
)


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    legal_name: Mapped[str] = mapped_column(String(200), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Department(Base):
    __tablename__ = "departments"
    __table_args__ = (UniqueConstraint("organization_id", "name", name="uq_departments_organization_name"), UniqueConstraint("organization_id", "code", name="uq_departments_organization_code"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    code: Mapped[str] = mapped_column(String(20), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    manager_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    users: Mapped[list["User"]] = relationship(secondary=user_departments, back_populates="departments")


class Risk(Base):
    __tablename__ = "risks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    likelihood: Mapped[int] = mapped_column(Integer, nullable=False)
    impact: Mapped[int] = mapped_column(Integer, nullable=False)
    owner: Mapped[str] = mapped_column(String(120), default="")
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), nullable=True, index=True)
    treatment: Mapped[str] = mapped_column(String(40), default="Mitigate")
    treatment_plan: Mapped[str] = mapped_column(Text, default="")
    implementation_date: Mapped[object | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="Open")
    residual_likelihood: Mapped[int | None] = mapped_column(Integer, nullable=True)
    residual_impact: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reassessment_date: Mapped[object | None] = mapped_column(Date, nullable=True)
    acceptance_status: Mapped[str] = mapped_column(String(24), default="Not Required")
    acceptance_reviewer_email: Mapped[str] = mapped_column(String(254), default="")
    acceptance_submitted_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    acceptance_notes: Mapped[str] = mapped_column(Text, default="")
    milestones: Mapped[list["RiskMilestone"]] = relationship(back_populates="risk", cascade="all, delete-orphan")
    reassessments: Mapped[list["RiskReassessment"]] = relationship(back_populates="risk", cascade="all, delete-orphan", order_by="RiskReassessment.created_at.desc()")
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())

    @property
    def inherent_score(self):
        return self.likelihood * self.impact

    @property
    def inherent_rating(self):
        score = self.inherent_score
        return "Very high" if score >= 20 else "High" if score >= 15 else "Medium" if score >= 10 else "Low" if score >= 5 else "Very low"

    @property
    def residual_score(self):
        return self.residual_likelihood * self.residual_impact if self.residual_likelihood and self.residual_impact else None

    @property
    def residual_rating(self):
        score = self.residual_score
        return "Very high" if score and score >= 20 else "High" if score and score >= 15 else "Medium" if score and score >= 10 else "Low" if score and score >= 5 else "Very low" if score else None


class RiskMilestone(Base):
    __tablename__ = "risk_milestones"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    risk_id: Mapped[int] = mapped_column(ForeignKey("risks.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    owner: Mapped[str] = mapped_column(String(120), default="")
    due_date: Mapped[object | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="Open")
    risk: Mapped[Risk] = relationship(back_populates="milestones")


class RiskReassessment(Base):
    __tablename__ = "risk_reassessments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    risk_id: Mapped[int] = mapped_column(ForeignKey("risks.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    assessed_on: Mapped[object] = mapped_column(Date, nullable=False)
    residual_likelihood: Mapped[int] = mapped_column(Integer, nullable=False)
    residual_impact: Mapped[int] = mapped_column(Integer, nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False)
    next_reassessment_date: Mapped[object] = mapped_column(Date, nullable=False)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())

    risk: Mapped[Risk] = relationship(back_populates="reassessments")


class Control(Base):
    __tablename__ = "controls"
    __table_args__ = (UniqueConstraint("organization_id", "reference", name="uq_controls_organization_reference"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    reference: Mapped[str] = mapped_column(String(20), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    objective: Mapped[str] = mapped_column(Text, default="")
    owner: Mapped[str] = mapped_column(String(120), default="")
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    performers: Mapped[list["User"]] = relationship(secondary=control_performers, back_populates="performing_controls")
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), nullable=True, index=True)
    classification: Mapped[str] = mapped_column(String(50), nullable=False)
    control_type: Mapped[str] = mapped_column(String(20), nullable=False, default="Preventive")
    frequency: Mapped[str] = mapped_column(String(20), nullable=False, default="Quarterly")
    assessment_status: Mapped[str] = mapped_column(String(20), nullable=False, default="Not Assessed")
    rating: Mapped[str | None] = mapped_column(String(30), nullable=True)
    due_date: Mapped[object | None] = mapped_column(Date, nullable=True)
    review_status: Mapped[str] = mapped_column(String(24), nullable=False, default="Not Submitted")
    reviewer_email: Mapped[str] = mapped_column(String(254), nullable=False, default="")
    submitted_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    review_notes: Mapped[str] = mapped_column(Text, default="")
    evidence_description: Mapped[str] = mapped_column(Text, default="")
    assessment_notes: Mapped[str] = mapped_column(Text, default="")
    is_starter: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    @property
    def performer_user_ids(self) -> list[int]:
        return [person.id for person in self.performers]

    @property
    def performer_names(self) -> list[str]:
        return [person.full_name for person in self.performers]


class SystemSetting(Base):
    __tablename__ = "system_settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[str] = mapped_column(String(255), nullable=False)


class Finding(Base):
    __tablename__ = "findings"
    __table_args__ = (UniqueConstraint("organization_id", "reference", name="uq_findings_organization_reference"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    reference: Mapped[str] = mapped_column(String(20), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    live_document: Mapped[str] = mapped_column(Text, default="")
    audit_source: Mapped[str] = mapped_column(String(200), default="")
    audit_period: Mapped[str] = mapped_column(String(100), default="")
    criteria: Mapped[str] = mapped_column(Text, default="")
    cause: Mapped[str] = mapped_column(Text, default="")
    impact: Mapped[str] = mapped_column(Text, default="")
    recommendation: Mapped[str] = mapped_column(Text, default="")
    management_response: Mapped[str] = mapped_column(Text, default="")
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), nullable=True, index=True)
    severity: Mapped[str] = mapped_column(String(20), nullable=False, default="Medium")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="Open")
    owner: Mapped[str] = mapped_column(String(120), default="")
    remediation_plan: Mapped[str] = mapped_column(Text, default="")
    due_date: Mapped[object | None] = mapped_column(Date, nullable=True)
    review_status: Mapped[str] = mapped_column(String(24), nullable=False, default="Not Submitted")
    reviewer_email: Mapped[str] = mapped_column(String(254), nullable=False, default="")
    submitted_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    review_notes: Mapped[str] = mapped_column(Text, default="")
    reviewed_document_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    control_id: Mapped[int | None] = mapped_column(ForeignKey("controls.id", ondelete="SET NULL"), nullable=True)
    risk_id: Mapped[int | None] = mapped_column(ForeignKey("risks.id", ondelete="SET NULL"), nullable=True)
    assignments: Mapped[list["FindingAssignment"]] = relationship(back_populates="finding", cascade="all, delete-orphan")
    document_versions: Mapped[list["FindingDocumentVersion"]] = relationship(back_populates="finding", cascade="all, delete-orphan", order_by="FindingDocumentVersion.version_number")
    actions: Mapped[list["FindingAction"]] = relationship(back_populates="finding", cascade="all, delete-orphan")
    risk_links: Mapped[list["FindingRiskLink"]] = relationship(back_populates="finding", cascade="all, delete-orphan")
    control_links: Mapped[list["FindingControlLink"]] = relationship(back_populates="finding", cascade="all, delete-orphan")
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    @property
    def assignee_ids(self):
        return [assignment.user_id for assignment in self.assignments if assignment.user and assignment.user.is_active]

    @property
    def assignees(self):
        return [{"id": assignment.user.id, "email": assignment.user.email, "full_name": assignment.user.full_name, "role": assignment.user.role}
                for assignment in self.assignments if assignment.user and assignment.user.is_active]

    @property
    def risk_ids(self):
        return sorted(set(([self.risk_id] if self.risk_id else []) + [item.risk_id for item in self.risk_links]))

    @property
    def control_ids(self):
        return sorted(set(([self.control_id] if self.control_id else []) + [item.control_id for item in self.control_links]))


class FindingDocumentVersion(Base):
    __tablename__ = "finding_document_versions"
    __table_args__ = (UniqueConstraint("finding_id", "version_number", name="uq_finding_document_version"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True, nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    editor_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    editor_name: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finding: Mapped[Finding] = relationship(back_populates="document_versions")


class FindingAction(Base):
    __tablename__ = "finding_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    owner: Mapped[str] = mapped_column(String(120), default="")
    due_date: Mapped[object | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="Open")
    finding: Mapped[Finding] = relationship(back_populates="actions")


class FindingRiskLink(Base):
    __tablename__ = "finding_risk_links"
    __table_args__ = (UniqueConstraint("finding_id", "risk_id", name="uq_finding_risk_link"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True, nullable=False)
    risk_id: Mapped[int] = mapped_column(ForeignKey("risks.id", ondelete="CASCADE"), index=True, nullable=False)
    finding: Mapped[Finding] = relationship(back_populates="risk_links")


class FindingControlLink(Base):
    __tablename__ = "finding_control_links"
    __table_args__ = (UniqueConstraint("finding_id", "control_id", name="uq_finding_control_link"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True, nullable=False)
    control_id: Mapped[int] = mapped_column(ForeignKey("controls.id", ondelete="CASCADE"), index=True, nullable=False)
    finding: Mapped[Finding] = relationship(back_populates="control_links")


class FindingAssignment(Base):
    __tablename__ = "finding_assignments"
    __table_args__ = (UniqueConstraint("finding_id", "user_id", name="uq_finding_assignment"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    finding: Mapped[Finding] = relationship(back_populates="assignments")
    user: Mapped["User"] = relationship()


class Evidence(Base):
    __tablename__ = "evidence"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), nullable=True, index=True)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_name: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    media_type: Mapped[str] = mapped_column(String(120), default="application/octet-stream")
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    control_id: Mapped[int | None] = mapped_column(ForeignKey("controls.id", ondelete="SET NULL"), nullable=True)
    finding_id: Mapped[int | None] = mapped_column(ForeignKey("findings.id", ondelete="SET NULL"), nullable=True)
    uploaded_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())
    document_versions: Mapped[list["EvidenceDocumentVersion"]] = relationship(back_populates="evidence", cascade="all, delete-orphan", order_by="EvidenceDocumentVersion.version_number")


class EvidenceDocumentVersion(Base):
    __tablename__ = "evidence_document_versions"
    __table_args__ = (UniqueConstraint("evidence_id", "version_number", name="uq_evidence_document_version"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    evidence_id: Mapped[int] = mapped_column(ForeignKey("evidence.id", ondelete="CASCADE"), index=True, nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    stored_name: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    editor_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    editor_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())
    evidence: Mapped[Evidence] = relationship(back_populates="document_versions")


class UserAccessGrant(Base):
    __tablename__ = "user_access_grants"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    permission: Mapped[str] = mapped_column(String(80), nullable=False)
    scope_type: Mapped[str] = mapped_column(String(20), nullable=False)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id", ondelete="CASCADE"), nullable=True, index=True)
    entity_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    entity_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    effect: Mapped[str] = mapped_column(String(10), nullable=False, default="allow")
    reason: Mapped[str] = mapped_column(Text, default="")
    expires_at: Mapped[object | None] = mapped_column(DateTime(timezone=True), nullable=True)
    granted_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())
    user: Mapped["User"] = relationship(back_populates="access_grants", foreign_keys=[user_id])


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="RESTRICT"), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True, nullable=False)
    first_name: Mapped[str] = mapped_column(String(60), nullable=False)
    last_name: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    job_title: Mapped[str | None] = mapped_column(String(120), nullable=True)
    department: Mapped[str | None] = mapped_column(String(120), nullable=True)
    employee_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    office_location: Mapped[str | None] = mapped_column(String(120), nullable=True)
    manager_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(30), nullable=False, default="Viewer")
    roles: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    responsibilities: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    departments: Mapped[list[Department]] = relationship(secondary=user_departments, back_populates="users")
    performing_controls: Mapped[list[Control]] = relationship(secondary=control_performers, back_populates="performers")
    access_grants: Mapped[list["UserAccessGrant"]] = relationship(back_populates="user", foreign_keys="UserAccessGrant.user_id", cascade="all, delete-orphan")

    @property
    def effective_roles(self) -> list[str]:
        return list(dict.fromkeys(self.roles or [self.role]))

    @property
    def effective_responsibilities(self) -> list[str]:
        return list(dict.fromkeys(self.responsibilities or []))

    def has_role(self, role: str) -> bool:
        return role in self.effective_roles or role in self.effective_responsibilities

    def has_any_role(self, roles) -> bool:
        requested = set(roles)
        return bool(requested.intersection(self.effective_roles) or requested.intersection(self.effective_responsibilities))

    def has_responsibility(self, responsibility: str) -> bool:
        return responsibility in self.effective_responsibilities

    def has_any_responsibility(self, responsibilities) -> bool:
        return bool(set(self.effective_responsibilities).intersection(responsibilities))


class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    csrf_token: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    organization_id: Mapped[int | None] = mapped_column(ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    actor_email: Mapped[str] = mapped_column(String(254), nullable=False, default="system")
    action: Mapped[str] = mapped_column(String(60), nullable=False)
    entity: Mapped[str] = mapped_column(String(60), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    details: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), server_default=func.now())


class NotificationDelivery(Base):
    __tablename__ = "notification_deliveries"
    __table_args__ = (UniqueConstraint("user_id", "delivery_date", name="uq_notification_delivery_user_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    delivery_date: Mapped[object] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="Pending")
    last_error: Mapped[str] = mapped_column(Text, default="")
    sent_at: Mapped[object | None] = mapped_column(DateTime(timezone=True), nullable=True)

"""Add finding detail/history/actions, many-to-many links, and risk follow-up."""

from alembic import op
from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func, inspect, text

revision = "0005_audit_depth"
down_revision = "0004_risk_owner_users"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    columns = {
        "risks": {
            "residual_likelihood": Column("residual_likelihood", Integer(), nullable=True),
            "residual_impact": Column("residual_impact", Integer(), nullable=True),
            "reassessment_date": Column("reassessment_date", Date(), nullable=True),
            "acceptance_status": Column("acceptance_status", String(24), nullable=False, server_default="Not Required"),
            "acceptance_reviewer_email": Column("acceptance_reviewer_email", String(254), nullable=False, server_default=""),
            "acceptance_notes": Column("acceptance_notes", Text(), nullable=False, server_default=""),
        },
        "findings": {
            "reviewed_document_version": Column("reviewed_document_version", Integer(), nullable=True),
            "audit_source": Column("audit_source", String(200), nullable=False, server_default=""),
            "audit_period": Column("audit_period", String(100), nullable=False, server_default=""),
            "criteria": Column("criteria", Text(), nullable=False, server_default=""),
            "cause": Column("cause", Text(), nullable=False, server_default=""),
            "impact": Column("impact", Text(), nullable=False, server_default=""),
            "recommendation": Column("recommendation", Text(), nullable=False, server_default=""),
            "management_response": Column("management_response", Text(), nullable=False, server_default=""),
        },
    }
    for table, new_columns in columns.items():
        existing = {column["name"] for column in inspect(bind).get_columns(table)}
        for name, column in new_columns.items():
            if name not in existing:
                op.add_column(table, column)

    tables = inspect(bind).get_table_names()
    definitions = {
        "risk_milestones": [
            Column("id", Integer(), primary_key=True),
            Column("risk_id", Integer(), ForeignKey("risks.id", ondelete="CASCADE"), nullable=False),
            Column("title", String(200), nullable=False),
            Column("owner_user_id", Integer(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            Column("owner", String(120), nullable=False, server_default=""),
            Column("due_date", Date(), nullable=True),
            Column("status", String(20), nullable=False, server_default="Open"),
        ],
        "finding_document_versions": [
            Column("id", Integer(), primary_key=True),
            Column("finding_id", Integer(), ForeignKey("findings.id", ondelete="CASCADE"), nullable=False),
            Column("version_number", Integer(), nullable=False),
            Column("content", Text(), nullable=False),
            Column("editor_user_id", Integer(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            Column("editor_name", String(120), nullable=False, server_default=""),
            Column("created_at", DateTime(timezone=True), server_default=func.now()),
            UniqueConstraint("finding_id", "version_number", name="uq_finding_document_version"),
        ],
        "finding_actions": [
            Column("id", Integer(), primary_key=True),
            Column("finding_id", Integer(), ForeignKey("findings.id", ondelete="CASCADE"), nullable=False),
            Column("title", String(200), nullable=False),
            Column("description", Text(), nullable=False, server_default=""),
            Column("owner_user_id", Integer(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            Column("owner", String(120), nullable=False, server_default=""),
            Column("due_date", Date(), nullable=True),
            Column("status", String(20), nullable=False, server_default="Open"),
        ],
        "finding_risk_links": [
            Column("id", Integer(), primary_key=True),
            Column("finding_id", Integer(), ForeignKey("findings.id", ondelete="CASCADE"), nullable=False),
            Column("risk_id", Integer(), ForeignKey("risks.id", ondelete="CASCADE"), nullable=False),
            UniqueConstraint("finding_id", "risk_id", name="uq_finding_risk_link"),
        ],
        "finding_control_links": [
            Column("id", Integer(), primary_key=True),
            Column("finding_id", Integer(), ForeignKey("findings.id", ondelete="CASCADE"), nullable=False),
            Column("control_id", Integer(), ForeignKey("controls.id", ondelete="CASCADE"), nullable=False),
            UniqueConstraint("finding_id", "control_id", name="uq_finding_control_link"),
        ],
    }
    for table, definition in definitions.items():
        if table not in tables:
            op.create_table(table, *definition)
    for table, column in (("risk_milestones", "risk_id"), ("finding_document_versions", "finding_id"), ("finding_actions", "finding_id"), ("finding_risk_links", "finding_id"), ("finding_risk_links", "risk_id"), ("finding_control_links", "finding_id"), ("finding_control_links", "control_id")):
        index_name = f"ix_{table}_{column}"
        if table in definitions and table in inspect(bind).get_table_names() and not any(index["name"] == index_name for index in inspect(bind).get_indexes(table)):
            op.create_index(index_name, table, [column])

    for finding_id, risk_id, control_id, live_document in bind.execute(text("SELECT id, risk_id, control_id, live_document FROM findings")).all():
        if risk_id:
            bind.execute(text("INSERT INTO finding_risk_links (finding_id, risk_id) VALUES (:finding_id, :risk_id)"), {"finding_id": finding_id, "risk_id": risk_id})
        if control_id:
            bind.execute(text("INSERT INTO finding_control_links (finding_id, control_id) VALUES (:finding_id, :control_id)"), {"finding_id": finding_id, "control_id": control_id})
        if live_document:
            bind.execute(text("INSERT INTO finding_document_versions (finding_id, version_number, content, editor_name) VALUES (:finding_id, 1, :content, 'Migration')"), {"finding_id": finding_id, "content": live_document})


def downgrade():
    raise RuntimeError("Audit findings and risk history are retained; restore a database backup to roll back this migration.")

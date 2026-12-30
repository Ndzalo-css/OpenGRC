"""Track versions of evidence files opened in the office editor."""

from alembic import op
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, UniqueConstraint, func, inspect

revision = "0006_evidence_document_versions"
down_revision = "0005_audit_depth"
branch_labels = None
depends_on = None


def upgrade():
    if "evidence_document_versions" not in inspect(op.get_bind()).get_table_names():
        op.create_table(
            "evidence_document_versions",
            Column("id", Integer(), primary_key=True),
            Column("evidence_id", Integer(), ForeignKey("evidence.id", ondelete="CASCADE"), nullable=False),
            Column("version_number", Integer(), nullable=False),
            Column("stored_name", String(80), unique=True, nullable=False),
            Column("size_bytes", Integer(), nullable=False),
            Column("editor_user_id", Integer(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            Column("editor_name", String(120), nullable=False, server_default=""),
            Column("created_at", DateTime(timezone=True), server_default=func.now()),
            UniqueConstraint("evidence_id", "version_number", name="uq_evidence_document_version"),
        )
        op.create_index("ix_evidence_document_versions_evidence_id", "evidence_document_versions", ["evidence_id"])


def downgrade():
    if "evidence_document_versions" in inspect(op.get_bind()).get_table_names():
        op.drop_table("evidence_document_versions")

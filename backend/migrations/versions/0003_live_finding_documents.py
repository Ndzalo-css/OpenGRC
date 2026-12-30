"""Add shared finding documents and multiple staff assignments."""

from alembic import op
from sqlalchemy import Column, ForeignKey, Integer, Text, UniqueConstraint, inspect

revision = "0003_live_finding_documents"
down_revision = "0002_workflow_fields"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    existing = {column["name"] for column in inspect(bind).get_columns("findings")}
    if "live_document" not in existing:
        op.add_column("findings", Column("live_document", Text(), nullable=False, server_default=""))
    if "finding_assignments" not in inspect(bind).get_table_names():
        op.create_table(
            "finding_assignments",
            Column("id", Integer(), primary_key=True),
            Column("finding_id", Integer(), ForeignKey("findings.id", ondelete="CASCADE"), nullable=False),
            Column("user_id", Integer(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            UniqueConstraint("finding_id", "user_id", name="uq_finding_assignment"),
        )
        op.create_index("ix_finding_assignments_finding_id", "finding_assignments", ["finding_id"])
        op.create_index("ix_finding_assignments_user_id", "finding_assignments", ["user_id"])


def downgrade():
    raise RuntimeError("Finding document history is retained; restore a database backup to roll back this migration.")

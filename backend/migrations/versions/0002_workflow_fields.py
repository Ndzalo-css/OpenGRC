"""Add workflow review fields to databases created before Phase 6."""

from alembic import op
from sqlalchemy import Column, Date, String, Text, inspect

revision = "0002_workflow_fields"
down_revision = "0001_baseline"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    columns_by_table = {
        "controls": {
            "due_date": Column("due_date", Date(), nullable=True),
            "review_status": Column("review_status", String(24), nullable=False, server_default="Not Submitted"),
            "reviewer_email": Column("reviewer_email", String(254), nullable=False, server_default=""),
            "review_notes": Column("review_notes", Text(), nullable=False, server_default=""),
        },
        "findings": {
            "review_status": Column("review_status", String(24), nullable=False, server_default="Not Submitted"),
            "reviewer_email": Column("reviewer_email", String(254), nullable=False, server_default=""),
            "review_notes": Column("review_notes", Text(), nullable=False, server_default=""),
        },
    }
    for table_name, columns in columns_by_table.items():
        existing = {column["name"] for column in inspect(bind).get_columns(table_name)}
        for column_name, column in columns.items():
            if column_name not in existing:
                op.add_column(table_name, column)


def downgrade():
    raise RuntimeError("Workflow history is retained; restore a database backup to roll back this migration.")

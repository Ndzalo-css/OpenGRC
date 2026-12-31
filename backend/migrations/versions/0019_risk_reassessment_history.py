"""Store completed risk reassessments as an audit history."""

import sqlalchemy as sa
from alembic import op

revision = "0019_risk_reassessment_history"
down_revision = "0018_risk_implementation_date"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "risk_reassessments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("risk_id", sa.Integer(), sa.ForeignKey("risks.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("assessed_on", sa.Date(), nullable=False),
        sa.Column("residual_likelihood", sa.Integer(), nullable=False),
        sa.Column("residual_impact", sa.Integer(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("next_reassessment_date", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_risk_reassessments_risk_id", "risk_reassessments", ["risk_id"])


def downgrade():
    op.drop_index("ix_risk_reassessments_risk_id", table_name="risk_reassessments")
    op.drop_table("risk_reassessments")

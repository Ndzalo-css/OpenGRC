"""Add target implementation dates for risk treatments."""

import sqlalchemy as sa
from alembic import op

revision = "0018_risk_implementation_date"
down_revision = "0017_control_performers"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("risks", sa.Column("implementation_date", sa.Date(), nullable=True))


def downgrade():
    op.drop_column("risks", "implementation_date")

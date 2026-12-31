"""Allow separate users to perform assigned controls."""

from alembic import op
import sqlalchemy as sa

revision = "0017_control_performers"
down_revision = "0016_simplified_roles"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "control_performers",
        sa.Column("control_id", sa.Integer(), sa.ForeignKey("controls.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    )


def downgrade():
    op.drop_table("control_performers")

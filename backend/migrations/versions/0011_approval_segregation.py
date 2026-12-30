"""Record the submitter for approval segregation-of-duties checks."""

from alembic import op
import sqlalchemy as sa

revision = "0011_approval_segregation"
down_revision = "0010_multi_role_users"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("risks", sa.Column("acceptance_submitted_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True))
    op.add_column("controls", sa.Column("submitted_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True))
    op.add_column("findings", sa.Column("submitted_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True))


def downgrade():
    op.drop_column("findings", "submitted_by_user_id")
    op.drop_column("controls", "submitted_by_user_id")
    op.drop_column("risks", "acceptance_submitted_by_user_id")

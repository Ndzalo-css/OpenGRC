"""Allow users to hold multiple GRC roles."""

from alembic import op
import sqlalchemy as sa

revision = "0010_multi_role_users"
down_revision = "0009_grc_role_model"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("roles", sa.JSON(), nullable=True))
    bind = op.get_bind()
    users = sa.table("users", sa.column("id", sa.Integer), sa.column("role", sa.String), sa.column("roles", sa.JSON))
    rows = bind.execute(sa.select(users.c.id, users.c.role)).all()
    for user_id, role in rows:
        bind.execute(
            sa.update(users).where(users.c.id == user_id).values(roles=[role]),
        )


def downgrade():
    op.drop_column("users", "roles")

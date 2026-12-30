"""Store first and last names separately on user accounts."""

import sqlalchemy as sa
from alembic import op

revision = "0015_user_name_parts"
down_revision = "0014_org_scoped_keys"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("first_name", sa.String(length=60), nullable=False, server_default=""))
    op.add_column("users", sa.Column("last_name", sa.String(length=60), nullable=False, server_default=""))
    bind = op.get_bind()
    users = sa.table("users", sa.column("id", sa.Integer), sa.column("full_name", sa.String), sa.column("first_name", sa.String), sa.column("last_name", sa.String))
    for user_id, full_name in bind.execute(sa.select(users.c.id, users.c.full_name)).all():
        name_parts = (full_name or "").strip().split(maxsplit=1)
        first_name = name_parts[0] if name_parts else "User"
        last_name = name_parts[1] if len(name_parts) > 1 else ""
        bind.execute(sa.update(users).where(users.c.id == user_id).values(first_name=first_name[:60], last_name=last_name[:60]))


def downgrade():
    op.drop_column("users", "last_name")
    op.drop_column("users", "first_name")

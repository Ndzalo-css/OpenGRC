"""Link risk owners to Control Owner accounts."""

from alembic import op
from sqlalchemy import Column, ForeignKey, Integer, inspect, text

revision = "0004_risk_owner_users"
down_revision = "0003_live_finding_documents"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    if "owner_user_id" not in {column["name"] for column in inspect(bind).get_columns("risks")}:
        op.add_column("risks", Column("owner_user_id", Integer(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True))
    people = bind.execute(text("SELECT id, full_name FROM users WHERE role = 'Control Owner'")).all()
    matches = {}
    for user_id, full_name in people:
        matches.setdefault(full_name.casefold(), []).append((user_id, full_name))
    for records in matches.values():
        if len(records) != 1:
            continue
        user_id, full_name = records[0]
        bind.execute(
            text("UPDATE risks SET owner_user_id = :user_id WHERE owner_user_id IS NULL AND lower(owner) = lower(:full_name)"),
            {"user_id": user_id, "full_name": full_name},
        )


def downgrade():
    raise RuntimeError("Risk ownership links are retained; restore a database backup to roll back this migration.")

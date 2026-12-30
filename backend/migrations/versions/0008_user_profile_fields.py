"""Add staff profile and reporting manager fields to user accounts."""

from alembic import op
from sqlalchemy import Column, ForeignKey, Integer, String, inspect

revision = "0008_user_profile_fields"
down_revision = "0007_khula_workspace_name"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    existing = {column["name"] for column in inspect(bind).get_columns("users")}
    columns = (
        ("job_title", Column("job_title", String(120), nullable=True)),
        ("department", Column("department", String(120), nullable=True)),
        ("employee_id", Column("employee_id", String(40), nullable=True)),
        ("phone", Column("phone", String(40), nullable=True)),
        ("office_location", Column("office_location", String(120), nullable=True)),
        ("manager_user_id", Column("manager_user_id", Integer(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)),
    )
    for name, column in columns:
        if name not in existing:
            op.add_column("users", column)
    indexes = {index["name"] for index in inspect(bind).get_indexes("users")}
    if "ix_users_manager_user_id" not in indexes:
        op.create_index("ix_users_manager_user_id", "users", ["manager_user_id"])


def downgrade():
    bind = op.get_bind()
    if "ix_users_manager_user_id" in {index["name"] for index in inspect(bind).get_indexes("users")}:
        op.drop_index("ix_users_manager_user_id", table_name="users")
    existing = {column["name"] for column in inspect(bind).get_columns("users")}
    for name in ("manager_user_id", "office_location", "phone", "employee_id", "department", "job_title"):
        if name in existing:
            op.drop_column("users", name)

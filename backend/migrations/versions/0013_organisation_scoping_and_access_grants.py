"""Add organisation boundaries and scoped per-user access grants."""

from alembic import op
import sqlalchemy as sa

revision = "0013_organisation_access_grants"
down_revision = "0012_departments_and_scoping"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "organizations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("code", sa.String(30), nullable=False, unique=True),
        sa.Column("legal_name", sa.String(200), nullable=False, server_default=""),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    bind = op.get_bind()
    bind.execute(sa.text("INSERT INTO organizations (name, code, legal_name, description, is_active) VALUES (:name, :code, :legal, :description, true)"), {
        "name": "KHULA Control Point", "code": "KHULA", "legal": "", "description": "Primary organisation workspace",
    })
    organization_id = bind.execute(sa.text("SELECT id FROM organizations WHERE code = 'KHULA'")).scalar_one()

    scoped_tables = ("users", "departments", "risks", "controls", "findings", "evidence")
    for table in scoped_tables:
        op.add_column(table, sa.Column("organization_id", sa.Integer(), nullable=True))
        op.create_foreign_key(f"fk_{table}_organization_id", table, "organizations", ["organization_id"], ["id"], ondelete="CASCADE" if table != "users" else "RESTRICT")
        op.create_index(f"ix_{table}_organization_id", table, ["organization_id"])
        bind.execute(sa.text(f"UPDATE {table} SET organization_id = :organization_id WHERE organization_id IS NULL"), {"organization_id": organization_id})
        op.alter_column(table, "organization_id", nullable=False)

    op.add_column("audit_logs", sa.Column("organization_id", sa.Integer(), nullable=True))
    op.create_foreign_key("fk_audit_logs_organization_id", "audit_logs", "organizations", ["organization_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_audit_logs_organization_id", "audit_logs", ["organization_id"])
    bind.execute(sa.text("UPDATE audit_logs SET organization_id = :organization_id WHERE organization_id IS NULL"), {"organization_id": organization_id})

    op.create_table(
        "user_access_grants",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organization_id", sa.Integer(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("permission", sa.String(80), nullable=False),
        sa.Column("scope_type", sa.String(20), nullable=False),
        sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id", ondelete="CASCADE"), nullable=True),
        sa.Column("entity_type", sa.String(40), nullable=True),
        sa.Column("entity_id", sa.Integer(), nullable=True),
        sa.Column("effect", sa.String(10), nullable=False, server_default="allow"),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("granted_by_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_user_access_grants_organization_id", "user_access_grants", ["organization_id"])
    op.create_index("ix_user_access_grants_user_id", "user_access_grants", ["user_id"])
    op.create_index("ix_user_access_grants_department_id", "user_access_grants", ["department_id"])


def downgrade():
    op.drop_index("ix_user_access_grants_department_id", table_name="user_access_grants")
    op.drop_index("ix_user_access_grants_user_id", table_name="user_access_grants")
    op.drop_index("ix_user_access_grants_organization_id", table_name="user_access_grants")
    op.drop_table("user_access_grants")
    op.drop_index("ix_audit_logs_organization_id", table_name="audit_logs")
    op.drop_constraint("fk_audit_logs_organization_id", "audit_logs", type_="foreignkey")
    op.drop_column("audit_logs", "organization_id")
    for table in ("evidence", "findings", "controls", "risks", "departments", "users"):
        op.drop_index(f"ix_{table}_organization_id", table_name=table)
        op.drop_constraint(f"fk_{table}_organization_id", table, type_="foreignkey")
        op.drop_column(table, "organization_id")
    op.drop_table("organizations")

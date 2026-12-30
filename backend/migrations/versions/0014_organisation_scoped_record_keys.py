"""Allow stable department and record keys to repeat across organisations."""

from alembic import op

revision = "0014_org_scoped_keys"
down_revision = "0013_organisation_access_grants"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint("departments_name_key", "departments", type_="unique")
    op.drop_constraint("departments_code_key", "departments", type_="unique")
    op.create_unique_constraint("uq_departments_organization_name", "departments", ["organization_id", "name"])
    op.create_unique_constraint("uq_departments_organization_code", "departments", ["organization_id", "code"])
    op.drop_index("ix_controls_reference", table_name="controls")
    op.create_index("uq_controls_organization_reference", "controls", ["organization_id", "reference"], unique=True)
    op.drop_index("ix_findings_reference", table_name="findings")
    op.create_index("uq_findings_organization_reference", "findings", ["organization_id", "reference"], unique=True)


def downgrade():
    op.drop_index("uq_findings_organization_reference", table_name="findings")
    op.create_index("ix_findings_reference", "findings", ["reference"], unique=True)
    op.drop_index("uq_controls_organization_reference", table_name="controls")
    op.create_index("ix_controls_reference", "controls", ["reference"], unique=True)
    op.drop_constraint("uq_departments_organization_code", "departments", type_="unique")
    op.drop_constraint("uq_departments_organization_name", "departments", type_="unique")
    op.create_unique_constraint("departments_code_key", "departments", ["code"])
    op.create_unique_constraint("departments_name_key", "departments", ["name"])

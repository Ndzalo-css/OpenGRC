"""Map legacy account roles to the Khula GRC role model."""

from alembic import op
from sqlalchemy import text

revision = "0009_grc_role_model"
down_revision = "0008_user_profile_fields"
branch_labels = None
depends_on = None


def upgrade():
    op.get_bind().execute(text(
        "UPDATE users SET role = CASE role "
        "WHEN 'Admin' THEN 'Super Administrator' "
        "WHEN 'Auditor' THEN 'Internal Auditor' "
        "WHEN 'Viewer' THEN 'Read-Only / External Auditor' "
        "ELSE role END"
    ))


def downgrade():
    op.get_bind().execute(text(
        "UPDATE users SET role = CASE role "
        "WHEN 'Super Administrator' THEN 'Admin' "
        "WHEN 'GRC Manager' THEN 'Admin' "
        "WHEN 'Risk Manager / Risk Officer' THEN 'Auditor' "
        "WHEN 'Compliance Officer' THEN 'Auditor' "
        "WHEN 'Internal Auditor' THEN 'Auditor' "
        "WHEN 'Remediation Owner' THEN 'Control Owner' "
        "WHEN 'Risk / Compliance Approver' THEN 'Auditor' "
        "WHEN 'Executive / Management' THEN 'Viewer' "
        "WHEN 'Read-Only / External Auditor' THEN 'Viewer' "
        "ELSE role END"
    ))

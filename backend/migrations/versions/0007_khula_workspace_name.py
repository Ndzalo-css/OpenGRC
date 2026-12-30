"""Update the default saved workspace label to the Khula product name."""

from alembic import op
from sqlalchemy import text

revision = "0007_khula_workspace_name"
down_revision = "0006_evidence_document_versions"
branch_labels = None
depends_on = None


def upgrade():
    op.get_bind().execute(text(
        "UPDATE system_settings SET value = 'Khula Control Point' "
        "WHERE key = 'workspace_name' AND value IN ('OpenGRC', 'OpenGRC Control Center')"
    ))


def downgrade():
    op.get_bind().execute(text(
        "UPDATE system_settings SET value = 'OpenGRC Control Center' "
        "WHERE key = 'workspace_name' AND value = 'Khula Control Point'"
    ))

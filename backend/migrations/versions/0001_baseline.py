"""Baseline schema for existing and new OpenGRC installations."""

from alembic import op

from app.db.session import Base
import app.models  # noqa: F401 - register all tables with Base.metadata

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    # For a fresh database, create all current tables. On existing installations,
    # create_all skips existing tables and preserves their records.
    Base.metadata.create_all(bind=op.get_bind(), checkfirst=True)


def downgrade():
    raise RuntimeError("The baseline migration cannot be downgraded; restore a database backup instead.")

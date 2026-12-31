"""Replace legacy access roles with seven roles and user responsibilities."""

import sqlalchemy as sa
from alembic import op

revision = "0016_simplified_roles"
down_revision = "0015_user_name_parts"
branch_labels = None
depends_on = None

SYSTEM_ROLE_MAP = {
    "Super Administrator": "Super Administrator",
    "Admin": "Super Administrator",
    "GRC Manager": "GRC Manager",
    "Department Manager": "Department Manager",
    "GRC Officer": "GRC Officer",
    "Risk Manager / Risk Officer": "GRC Officer",
    "Compliance Officer": "GRC Officer",
    "Risk / Compliance Approver": "GRC Officer",
    "Contributor / Owner": "Contributor / Owner",
    "Control Owner": "Contributor / Owner",
    "Remediation Owner": "Contributor / Owner",
    "Auditor": "Auditor",
    "Internal Auditor": "Auditor",
    "Viewer": "Viewer",
    "Executive / Management": "Viewer",
    "Read-Only / External Auditor": "Viewer",
}

RESPONSIBILITY_MAP = {
    "Control Owner": "Control Owner",
    "Remediation Owner": "Remediation Owner",
}


def upgrade():
    op.add_column("users", sa.Column("responsibilities", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))
    bind = op.get_bind()
    users = sa.table(
        "users",
        sa.column("id", sa.Integer),
        sa.column("role", sa.String),
        sa.column("roles", sa.JSON),
        sa.column("responsibilities", sa.JSON),
    )
    role_rows = bind.execute(sa.select(users.c.id, users.c.role, users.c.roles)).all()

    assigned_risk_owners = set(bind.execute(sa.text("SELECT DISTINCT owner_user_id FROM risks WHERE owner_user_id IS NOT NULL")).scalars())
    assigned_risk_owners.update(bind.execute(sa.text("SELECT DISTINCT owner_user_id FROM risk_milestones WHERE owner_user_id IS NOT NULL")).scalars())
    assigned_control_owners = set(bind.execute(sa.text("SELECT DISTINCT owner_user_id FROM controls WHERE owner_user_id IS NOT NULL")).scalars())
    assigned_finding_owners = set(bind.execute(sa.text("SELECT DISTINCT user_id FROM finding_assignments WHERE user_id IS NOT NULL")).scalars())
    assigned_finding_owners.update(bind.execute(sa.text("SELECT DISTINCT owner_user_id FROM finding_actions WHERE owner_user_id IS NOT NULL")).scalars())

    for user_id, role, roles in role_rows:
        legacy_roles = list(dict.fromkeys(roles or ([role] if role else [])))
        simplified_roles = []
        responsibilities = []
        for legacy_role in legacy_roles:
            mapped_role = SYSTEM_ROLE_MAP.get(legacy_role)
            if mapped_role and mapped_role not in simplified_roles:
                simplified_roles.append(mapped_role)
            mapped_responsibility = RESPONSIBILITY_MAP.get(legacy_role)
            if mapped_responsibility and mapped_responsibility not in responsibilities:
                responsibilities.append(mapped_responsibility)

        if user_id in assigned_risk_owners:
            if "Contributor / Owner" not in simplified_roles:
                simplified_roles.append("Contributor / Owner")
            if "Risk Owner" not in responsibilities:
                responsibilities.append("Risk Owner")
        if user_id in assigned_control_owners:
            if "Contributor / Owner" not in simplified_roles:
                simplified_roles.append("Contributor / Owner")
            if "Control Owner" not in responsibilities:
                responsibilities.append("Control Owner")
        if user_id in assigned_finding_owners:
            if "Contributor / Owner" not in simplified_roles:
                simplified_roles.append("Contributor / Owner")
            if "Remediation Owner" not in responsibilities:
                responsibilities.append("Remediation Owner")

        simplified_roles = simplified_roles or ["Viewer"]
        primary_role = "Super Administrator" if "Super Administrator" in simplified_roles else simplified_roles[0]
        bind.execute(
            sa.update(users).where(users.c.id == user_id).values(
                role=primary_role,
                roles=simplified_roles,
                responsibilities=responsibilities,
            )
        )


def downgrade():
    bind = op.get_bind()
    users = sa.table(
        "users",
        sa.column("id", sa.Integer),
        sa.column("role", sa.String),
        sa.column("roles", sa.JSON),
        sa.column("responsibilities", sa.JSON),
    )
    for user_id, roles, responsibilities in bind.execute(sa.select(users.c.id, users.c.roles, users.c.responsibilities)).all():
        old_roles = []
        for role in roles or []:
            mapped = {
                "GRC Officer": "Risk Manager / Risk Officer",
                "Auditor": "Internal Auditor",
                "Viewer": "Read-Only / External Auditor",
            }.get(role, role)
            if role == "Contributor / Owner":
                if "Control Owner" in (responsibilities or []):
                    mapped = "Control Owner"
                elif "Remediation Owner" in (responsibilities or []):
                    mapped = "Remediation Owner"
                else:
                    mapped = "Control Owner"
            if mapped not in old_roles:
                old_roles.append(mapped)
        old_roles = old_roles or ["Read-Only / External Auditor"]
        bind.execute(sa.update(users).where(users.c.id == user_id).values(role=old_roles[0], roles=old_roles))
    op.drop_column("users", "responsibilities")

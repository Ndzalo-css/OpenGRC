"""Add department membership and department ownership to GRC records."""

import re

from alembic import op
import sqlalchemy as sa

revision = "0012_departments_and_scoping"
down_revision = "0011_approval_segregation"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "departments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False, unique=True),
        sa.Column("code", sa.String(20), nullable=False, unique=True),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("manager_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_table(
        "user_departments",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id", ondelete="CASCADE"), primary_key=True),
    )
    op.add_column("risks", sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True))
    op.add_column("controls", sa.Column("owner_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True))
    op.add_column("controls", sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True))
    op.add_column("findings", sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True))
    op.add_column("evidence", sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True))

    bind = op.get_bind()
    users = sa.table("users", sa.column("id", sa.Integer), sa.column("full_name", sa.String), sa.column("department", sa.String))
    departments = sa.table("departments", sa.column("id", sa.Integer), sa.column("name", sa.String), sa.column("code", sa.String), sa.column("description", sa.Text), sa.column("manager_user_id", sa.Integer), sa.column("is_active", sa.Boolean))
    memberships = sa.table("user_departments", sa.column("user_id", sa.Integer), sa.column("department_id", sa.Integer))
    controls = sa.table("controls", sa.column("id", sa.Integer), sa.column("owner", sa.String), sa.column("owner_user_id", sa.Integer), sa.column("department_id", sa.Integer))
    risks = sa.table("risks", sa.column("id", sa.Integer), sa.column("owner_user_id", sa.Integer), sa.column("department_id", sa.Integer))
    findings = sa.table("findings", sa.column("id", sa.Integer), sa.column("department_id", sa.Integer))
    assignments = sa.table("finding_assignments", sa.column("finding_id", sa.Integer), sa.column("user_id", sa.Integer))
    evidence = sa.table("evidence", sa.column("id", sa.Integer), sa.column("control_id", sa.Integer), sa.column("finding_id", sa.Integer), sa.column("department_id", sa.Integer))

    standard_departments = [
        ("Information Technology", "IT"), ("Finance", "FIN"), ("Human Resources", "HR"),
        ("Operations", "OPS"), ("Procurement", "PROC"), ("Legal & Compliance", "LEGAL"),
        ("Internal Audit", "AUDIT"), ("Risk Management", "RISK"),
    ]
    aliases = {"it": "Information Technology", "hr": "Human Resources"}
    stored_user_departments = {(row.department or "").strip() for row in bind.execute(sa.select(users.c.department)) if (row.department or "").strip()}
    department_names = list(dict.fromkeys([name for name, _code in standard_departments] + [aliases.get(name.casefold(), name) for name in sorted(stored_user_departments)]))
    code_overrides = {name: code for name, code in standard_departments}
    by_user_department = {}
    by_department_name = {}
    for name in department_names:
        base_code = code_overrides.get(name) or re.sub(r"[^A-Z0-9_-]", "", re.sub(r"\s+", "_", name.upper()))[:20] or "DEPT"
        code = base_code
        suffix = 1
        while bind.execute(sa.select(departments.c.id).where(departments.c.code == code)).first():
            suffix += 1
            code = f"{base_code[:max(1, 20 - len(str(suffix)) - 1)]}_{suffix}"
        bind.execute(sa.insert(departments).values(name=name, code=code, description="", is_active=True))
        department_id = bind.execute(sa.select(departments.c.id).where(departments.c.name == name)).scalar_one()
        by_department_name[name.casefold()] = department_id

    people = bind.execute(sa.select(users.c.id, users.c.full_name, users.c.department)).all()
    people_by_name = {}
    for person in people:
        people_by_name.setdefault((person.full_name or "").strip().casefold(), []).append(person)
        raw_name = (person.department or "").strip()
        name = aliases.get(raw_name.casefold(), raw_name)
        department_id = by_department_name.get(name.casefold()) if name else None
        if department_id:
            bind.execute(sa.insert(memberships).values(user_id=person.id, department_id=department_id))
            by_user_department[person.id] = department_id

    for control in bind.execute(sa.select(controls.c.id, controls.c.owner)).all():
        matches = people_by_name.get((control.owner or "").strip().casefold(), [])
        owner = matches[0] if len(matches) == 1 else None
        if owner:
            department_id = by_user_department.get(owner.id)
            bind.execute(sa.update(controls).where(controls.c.id == control.id).values(owner_user_id=owner.id, department_id=department_id))

    for risk in bind.execute(sa.select(risks.c.id, risks.c.owner_user_id)).all():
        department_id = by_user_department.get(risk.owner_user_id)
        if department_id:
            bind.execute(sa.update(risks).where(risks.c.id == risk.id).values(department_id=department_id))

    for finding_id, owner_id in bind.execute(sa.select(assignments.c.finding_id, assignments.c.user_id).order_by(assignments.c.finding_id)).all():
        department_id = by_user_department.get(owner_id)
        if department_id:
            bind.execute(sa.update(findings).where(findings.c.id == finding_id, findings.c.department_id.is_(None)).values(department_id=department_id))

    for item in bind.execute(sa.select(evidence.c.id, evidence.c.control_id, evidence.c.finding_id)).all():
        department_id = None
        if item.control_id:
            department_id = bind.execute(sa.select(controls.c.department_id).where(controls.c.id == item.control_id)).scalar_one_or_none()
        if department_id is None and item.finding_id:
            department_id = bind.execute(sa.select(findings.c.department_id).where(findings.c.id == item.finding_id)).scalar_one_or_none()
        if department_id:
            bind.execute(sa.update(evidence).where(evidence.c.id == item.id).values(department_id=department_id))


def downgrade():
    op.drop_column("evidence", "department_id")
    op.drop_column("findings", "department_id")
    op.drop_column("controls", "department_id")
    op.drop_column("controls", "owner_user_id")
    op.drop_column("risks", "department_id")
    op.drop_table("user_departments")
    op.drop_table("departments")

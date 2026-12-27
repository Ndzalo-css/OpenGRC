"""Example read-only backend script: print each control and its assessment status."""

from sqlalchemy import select

from app.models import Control


with SessionLocal() as db:
    controls = db.scalars(select(Control).order_by(Control.reference)).all()
    if not controls:
        print("No controls are recorded yet.")
    for control in controls:
        print(f"{control.reference}: {control.title} — {control.assessment_status}")

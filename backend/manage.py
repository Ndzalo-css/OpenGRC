"""Run project-aware maintenance scripts inside the Khula Control Point backend."""

from __future__ import annotations

import argparse
import code
import getpass
import runpy
import sys
import time
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from pydantic import ValidationError

from app.core.security import hash_password
from app.roles import ALL_ROLES, SUPER_ADMIN
from app.schemas import UserCreate


def load_project():
    """Load the app so DB settings, models, and startup schema updates are ready."""
    import app.main  # noqa: F401

    from app.db.session import Base, SessionLocal, engine
    from app.models import AuditLog, Control, Evidence, Finding, NotificationDelivery, Risk, SystemSetting, User

    return {
        "Base": Base,
        "SessionLocal": SessionLocal,
        "engine": engine,
        "AuditLog": AuditLog,
        "Control": Control,
        "Evidence": Evidence,
        "Finding": Finding,
        "NotificationDelivery": NotificationDelivery,
        "Risk": Risk,
        "SystemSetting": SystemSetting,
        "User": User,
    }


def alembic_config():
    from alembic.config import Config

    return Config(str(BACKEND_DIR / "alembic.ini"))


def migrate(revision: str = "head") -> None:
    from alembic import command

    load_project()
    command.upgrade(alembic_config(), revision)

    import app.main as app_main

    app_main.seed_starter_controls()
    app_main.seed_initial_admin()
    print(f"Khula Control Point database is migrated to {revision}.")


def make_migration(message: str) -> None:
    from alembic import command

    load_project()
    command.revision(alembic_config(), message=message, autogenerate=True)


def show_migrations(current: bool = False) -> None:
    from alembic import command

    load_project()
    if current:
        command.current(alembic_config(), verbose=True)
    else:
        command.history(alembic_config(), verbose=True)


def create_user(role: str, email: str | None = None, full_name: str | None = None) -> None:
    load_project()
    from sqlalchemy import select

    from app.audit import record_audit
    from app.db.session import SessionLocal
    from app.models import Organization, User

    email = (email or input("Email: ")).strip()
    full_name = (full_name or input("Full name: ")).strip()
    password = getpass.getpass("Password (12+ characters): ")
    confirmation = getpass.getpass("Confirm password: ")
    if password != confirmation:
        raise SystemExit("Passwords did not match.")
    try:
        values = UserCreate(email=email, full_name=full_name, role=role, password=password)
    except ValidationError as exc:
        for error in exc.errors():
            print(f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}")
        raise SystemExit("User was not created.") from exc

    with SessionLocal() as db:
        existing = db.scalar(select(User.id).where(User.email == values.email))
        if existing is not None:
            raise SystemExit(f"A user with {values.email} already exists.")
        organization_id = db.scalar(select(Organization.id).order_by(Organization.id).limit(1))
        if organization_id is None:
            raise SystemExit("Run the database migrations to create an organisation first.")
        user = User(
            organization_id=organization_id,
            email=values.email,
            full_name=values.full_name,
            password_hash=hash_password(values.password),
            role=values.role,
            is_active=True,
        )
        db.add(user)
        db.flush()
        record_audit(db, user, "create", "user", user.id, f"Created from backend manage.py with role {user.role}")
        db.commit()
        print(f"Created {user.role} account for {user.full_name} ({user.email}).")


def send_reminders() -> None:
    load_project()
    from app.notifications import send_due_reminders

    result = send_due_reminders()
    print("Reminder run: " + ", ".join(f"{key}={value}" for key, value in result.items()))


def notification_worker(interval: int) -> None:
    print(f"Khula Control Point reminder worker started; checking every {interval} seconds.", flush=True)
    while True:
        try:
            send_reminders()
        except Exception as exc:
            print(f"Reminder run failed: {exc}", file=sys.stderr, flush=True)
        time.sleep(max(60, interval))


def run_script(script_name: str, script_args: list[str]) -> None:
    script_path = (BACKEND_DIR / script_name).resolve()
    try:
        script_path.relative_to(BACKEND_DIR)
    except ValueError as exc:
        raise SystemExit("Scripts must be inside the backend directory.") from exc
    if script_path.suffix.lower() != ".py" or not script_path.is_file():
        raise SystemExit(f"Python script not found: {script_name}")

    context = load_project()
    sys.argv = [str(script_path), *script_args]
    runpy.run_path(str(script_path), init_globals=context, run_name="__main__")


def open_shell() -> None:
    context = load_project()
    print("Khula Control Point backend shell. Use SessionLocal() for database sessions; exit() to close.")
    code.interact(local=context)


def main() -> None:
    parser = argparse.ArgumentParser(description="Khula Control Point backend management commands")
    commands = parser.add_subparsers(dest="command", required=True)
    migrate_parser = commands.add_parser("migrate", help="Apply versioned database migrations")
    migrate_parser.add_argument("revision", nargs="?", default="head", help="Migration target (default: head)")
    revision_parser = commands.add_parser("makemigrations", help="Generate an Alembic migration from model changes")
    revision_parser.add_argument("--message", "-m", required=True, help="Short migration description")
    commands.add_parser("showmigrations", help="List database migration revisions")
    commands.add_parser("db-current", help="Show the current database migration revision")
    commands.add_parser("shell", help="Open an interactive shell with Khula Control Point models loaded")
    superuser_parser = commands.add_parser("createsuperuser", help="Interactively create a Super Administrator account")
    superuser_parser.add_argument("--email")
    superuser_parser.add_argument("--name", dest="full_name")
    user_parser = commands.add_parser("createuser", help="Interactively create a user account")
    user_parser.add_argument("--email")
    user_parser.add_argument("--name", dest="full_name")
    user_parser.add_argument("--role", choices=ALL_ROLES, default="Read-Only / External Auditor")
    commands.add_parser("send-reminders", help="Send the current due-work email digest once")
    worker_parser = commands.add_parser("notification-worker", help="Run scheduled email reminders continuously")
    worker_parser.add_argument("--interval", type=int, default=3600, help="Seconds between reminder checks")
    run_parser = commands.add_parser("run", help="Run a Python file stored inside the backend folder")
    run_parser.add_argument("script", help="Script path relative to backend/, for example scripts/my_task.py")
    run_parser.add_argument("script_args", nargs=argparse.REMAINDER, help="Arguments passed to the script after --")
    args = parser.parse_args()

    if args.command == "migrate":
        migrate(args.revision)
    elif args.command == "makemigrations":
        make_migration(args.message)
    elif args.command == "showmigrations":
        show_migrations()
    elif args.command == "db-current":
        show_migrations(current=True)
    elif args.command == "createsuperuser":
        create_user(SUPER_ADMIN, args.email, args.full_name)
    elif args.command == "createuser":
        create_user(args.role, args.email, args.full_name)
    elif args.command == "shell":
        open_shell()
    elif args.command == "send-reminders":
        send_reminders()
    elif args.command == "notification-worker":
        notification_worker(args.interval)
    elif args.command == "run":
        script_args = args.script_args[1:] if args.script_args[:1] == ["--"] else args.script_args
        run_script(args.script, script_args)


if __name__ == "__main__":
    main()

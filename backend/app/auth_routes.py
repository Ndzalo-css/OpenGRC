import hashlib
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.core.config import settings
from app.core.security import SESSION_COOKIE, current_user, hash_password, new_session, require_roles, revoke_user_sessions, verify_password
from app.db.session import get_db
from app.models import AuditLog, Department, NotificationDelivery, SystemSetting, User, UserSession
from app.roles import CONTRIBUTOR_OWNER, DEPARTMENT_MANAGER, GRC_MANAGER, INTERNAL_AUDITOR, RISK_APPROVER, SUPER_ADMIN
from app.schemas import AuditLogOut, LoginInput, SettingsUpdate, UserCreate, UserOut, UserUpdate

router = APIRouter()
ADMIN = (SUPER_ADMIN, GRC_MANAGER)
SYSTEM_ADMIN = (SUPER_ADMIN,)
AUDIT_READ = (SUPER_ADMIN, GRC_MANAGER, INTERNAL_AUDITOR, RISK_APPROVER)


def public_user(user: User):
    return UserOut.model_validate(user)


def ensure_admin_remains(db: Session, target: User, new_roles: list[str] | None = None, new_active: bool | None = None):
    next_roles = new_roles if new_roles is not None else target.effective_roles
    remains_admin = SUPER_ADMIN in next_roles and (target.is_active if new_active is None else new_active)
    if target.has_role(SUPER_ADMIN) and target.is_active and not remains_admin:
        active_admins = sum(person.has_role(SUPER_ADMIN) for person in db.scalars(select(User).where(User.is_active.is_(True))).all())
        if active_admins <= 1:
            raise HTTPException(400, "The last active administrator cannot be removed or deactivated")


def validate_user_manager(db: Session, manager_user_id: int | None, target_user_id: int | None = None):
    if manager_user_id is None:
        return
    if manager_user_id == target_user_id:
        raise HTTPException(400, "A user cannot be their own reporting manager")
    manager = db.get(User, manager_user_id)
    if manager is None or not manager.is_active:
        raise HTTPException(400, "Select an active user as the reporting manager")


def assign_departments(db: Session, user: User, department_ids: list[int], roles: list[str]):
    ids = set(department_ids)
    departments = db.scalars(select(Department).where(Department.id.in_(ids), Department.organization_id == user.organization_id, Department.is_active.is_(True))).all() if ids else []
    if len(departments) != len(ids):
        raise HTTPException(422, "Choose active departments")
    if DEPARTMENT_MANAGER in roles and not departments:
        raise HTTPException(422, "Department Managers must be assigned to at least one department")
    user.departments = departments
    user.department = ", ".join(item.name for item in sorted(departments, key=lambda item: item.name.casefold()))[:120] or None


@router.get("/api/auth/status", tags=["Authentication"])
def auth_status(db: Session = Depends(get_db)):
    users_count = db.scalar(select(func.count(User.id))) or 0
    credentials_configured = bool(settings.initial_admin_email.strip() and settings.initial_admin_password)
    return {"users_exist": users_count > 0, "initial_admin_configured": credentials_configured, "setup_needed": users_count == 0}


@router.post("/api/auth/login", tags=["Authentication"])
def login(data: LoginInput, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email))
    if user is None or not user.is_active or not verify_password(data.password, user.password_hash):
        record_audit(db, None, "login_failed", "auth", details=f"Rejected sign-in for {data.email}")
        db.commit()
        raise HTTPException(401, "Email or password is incorrect")
    raw_token, csrf_token = new_session(db, user)
    record_audit(db, user, "login", "auth", user.id, "Signed in")
    db.commit()
    response.set_cookie(
        SESSION_COOKIE,
        raw_token,
        max_age=max(1, settings.session_ttl_hours) * 3600,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/api",
    )
    return {"user": public_user(user), "csrf_token": csrf_token}


@router.get("/api/auth/me", tags=["Authentication"])
def me(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    raw_token = request.cookies.get(SESSION_COOKIE, "")
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    session = db.scalar(select(UserSession).where(UserSession.token_hash == token_hash, UserSession.user_id == user.id))
    if session is None or session.expires_at <= datetime.now(timezone.utc):
        raise HTTPException(401, "Session expired. Sign in again.")
    return {"user": public_user(user), "csrf_token": session.csrf_token}


@router.post("/api/auth/logout", tags=["Authentication"])
def logout(request: Request, response: Response, db: Session = Depends(get_db), user: User = Depends(current_user)):
    raw_token = request.cookies.get(SESSION_COOKIE, "")
    if raw_token:
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        session = db.scalar(select(UserSession).where(UserSession.token_hash == token_hash))
        if session:
            db.delete(session)
    record_audit(db, user, "logout", "auth", user.id, "Signed out")
    db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/api", httponly=True, secure=settings.cookie_secure, samesite="lax")
    return {"status": "signed_out"}


@router.get("/api/users", response_model=list[UserOut], tags=["Users"])
def list_users(db: Session = Depends(get_db), _user: User = Depends(require_roles(*ADMIN))):
    return db.scalars(select(User).where(User.organization_id == _user.organization_id).order_by(User.full_name, User.id)).all()


@router.post("/api/users", response_model=UserOut, status_code=201, tags=["Users"])
def create_user(data: UserCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(*ADMIN))):
    validate_user_manager(db, data.manager_user_id)
    if data.manager_user_id and db.get(User, data.manager_user_id).organization_id != user.organization_id:
        raise HTTPException(422, "The reporting manager must belong to this organisation")
    profile = {key: (getattr(data, key) or "").strip() or None for key in ("job_title", "department", "employee_id", "phone", "office_location")}
    roles = data.roles or [data.role]
    obj = User(organization_id=user.organization_id, email=data.email, first_name=data.first_name, last_name=data.last_name, full_name=data.full_name, password_hash=hash_password(data.password), role=data.role or roles[0], roles=roles, responsibilities=data.responsibilities, is_active=True, manager_user_id=data.manager_user_id, **profile)
    assign_departments(db, obj, data.department_ids, roles)
    db.add(obj)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A user with this email already exists") from exc
    record_audit(db, user, "create", "user", obj.id, f"Created {obj.email} with roles {', '.join(obj.effective_roles)} and responsibilities {', '.join(obj.effective_responsibilities) or 'none'}")
    db.commit()
    db.refresh(obj)
    return obj


@router.put("/api/users/{user_id}", response_model=UserOut, tags=["Users"])
def update_user(user_id: int, data: UserUpdate, db: Session = Depends(get_db), actor: User = Depends(require_roles(*ADMIN))):
    obj = db.get(User, user_id)
    if obj is None:
        raise HTTPException(404, "User not found")
    if obj.organization_id != actor.organization_id:
        raise HTTPException(404, "User not found")
    changes = data.model_dump(exclude_unset=True)
    next_roles = changes.get("roles") if "roles" in changes else ([changes["role"]] if changes.get("role") else None)
    effective_next_roles = next_roles if next_roles is not None else obj.effective_roles
    next_responsibilities = changes.get("responsibilities", obj.effective_responsibilities)
    if next_responsibilities and CONTRIBUTOR_OWNER not in effective_next_roles:
        raise HTTPException(422, "Responsibilities can be assigned only with the Contributor / Owner system role")
    ensure_admin_remains(db, obj, next_roles, changes.get("is_active"))
    if "manager_user_id" in changes:
        validate_user_manager(db, changes["manager_user_id"], obj.id)
        if changes["manager_user_id"] and db.get(User, changes["manager_user_id"]).organization_id != actor.organization_id:
            raise HTTPException(422, "The reporting manager must belong to this organisation")
    if changes.get("full_name") is not None:
        name_parts = changes["full_name"].strip().split(maxsplit=1)
        obj.first_name = name_parts[0]
        obj.last_name = name_parts[1] if len(name_parts) > 1 else ""
    if changes.get("first_name") is not None:
        obj.first_name = changes["first_name"].strip()
    if changes.get("last_name") is not None:
        obj.last_name = changes["last_name"].strip()
    if "full_name" in changes or "first_name" in changes or "last_name" in changes:
        obj.full_name = f"{obj.first_name} {obj.last_name}".strip()
    for key in ("job_title", "department", "employee_id", "phone", "office_location"):
        if key in changes:
            obj_value = changes[key]
            setattr(obj, key, (obj_value or "").strip() or None)
    if "manager_user_id" in changes:
        obj.manager_user_id = changes["manager_user_id"]
    if next_roles is not None:
        obj.roles = list(dict.fromkeys(next_roles))
        obj.role = SUPER_ADMIN if SUPER_ADMIN in obj.roles else obj.roles[0]
        if CONTRIBUTOR_OWNER not in obj.roles:
            obj.responsibilities = []
    if "responsibilities" in changes:
        obj.responsibilities = list(dict.fromkeys(changes["responsibilities"] or []))
    if "department_ids" in changes or next_roles is not None:
        assign_departments(db, obj, changes.get("department_ids", [department.id for department in obj.departments]), obj.effective_roles)
    if changes.get("is_active") is not None:
        obj.is_active = changes["is_active"]
    if changes.get("password"):
        obj.password_hash = hash_password(changes["password"])
    if changes.get("password") or changes.get("is_active") is False:
        revoke_user_sessions(db, obj.id)
    details = ", ".join(f"{key} updated" for key in changes if key != "password")
    if "password" in changes:
        details = f"{details}, password reset".strip(", ")
    record_audit(db, actor, "update", "user", obj.id, details or "User updated")
    db.commit()
    db.refresh(obj)
    return obj


@router.delete("/api/users/{user_id}", status_code=204, tags=["Users"])
def delete_user(user_id: int, db: Session = Depends(get_db), actor: User = Depends(require_roles(*ADMIN))):
    obj = db.get(User, user_id)
    if obj is None:
        raise HTTPException(404, "User not found")
    if obj.organization_id != actor.organization_id:
        raise HTTPException(404, "User not found")
    if obj.id == actor.id:
        raise HTTPException(400, "You cannot delete your own account")
    ensure_admin_remains(db, obj, new_active=False)
    record_audit(db, actor, "delete", "user", obj.id, f"Deleted {obj.email}")
    db.delete(obj)
    db.commit()


@router.get("/api/settings", tags=["Settings"])
def get_settings(db: Session = Depends(get_db), _user: User = Depends(require_roles(*SYSTEM_ADMIN))):
    setting = db.get(SystemSetting, "workspace_name")
    reminders = db.get(SystemSetting, "email_reminders_enabled")
    reminder_days = db.get(SystemSetting, "reminder_days")
    recent_deliveries = db.execute(select(NotificationDelivery, User.email).join(User, User.id == NotificationDelivery.user_id).order_by(NotificationDelivery.delivery_date.desc(), NotificationDelivery.id.desc()).limit(10)).all()
    return {
        "workspace_name": setting.value if setting else "Khula Control Point",
        "session_ttl_hours": settings.session_ttl_hours,
        "secure_cookie": settings.cookie_secure,
        "email_reminders_enabled": reminders.value.lower() == "true" if reminders else False,
        "reminder_days": int(reminder_days.value) if reminder_days else 7,
        "smtp_configured": bool(settings.smtp_host.strip() and settings.smtp_sender.strip()),
        "smtp_sender": settings.smtp_sender,
        "recent_notification_deliveries": [{"recipient": email, "delivery_date": delivery.delivery_date, "status": delivery.status, "sent_at": delivery.sent_at, "last_error": delivery.last_error} for delivery, email in recent_deliveries],
    }


@router.put("/api/settings", tags=["Settings"])
def update_settings(data: SettingsUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(*SYSTEM_ADMIN))):
    if data.email_reminders_enabled and not (settings.smtp_host.strip() and settings.smtp_sender.strip()):
        raise HTTPException(400, "Configure SMTP_HOST and SMTP_SENDER in the server environment before enabling email reminders")
    setting = db.get(SystemSetting, "workspace_name")
    if setting is None:
        setting = SystemSetting(key="workspace_name", value=data.workspace_name.strip())
        db.add(setting)
    else:
        setting.value = data.workspace_name.strip()
    for key, value in (("email_reminders_enabled", str(data.email_reminders_enabled).lower()), ("reminder_days", str(data.reminder_days))):
        stored = db.get(SystemSetting, key)
        if stored is None:
            db.add(SystemSetting(key=key, value=value))
        else:
            stored.value = value
    record_audit(db, user, "update", "settings", "workspace", "Workspace and notification settings updated")
    db.commit()
    return {
        "workspace_name": setting.value,
        "session_ttl_hours": settings.session_ttl_hours,
        "secure_cookie": settings.cookie_secure,
        "email_reminders_enabled": data.email_reminders_enabled,
        "reminder_days": data.reminder_days,
        "smtp_configured": bool(settings.smtp_host.strip() and settings.smtp_sender.strip()),
        "smtp_sender": settings.smtp_sender,
        "recent_notification_deliveries": [],
    }


@router.get("/api/audit-logs", response_model=list[AuditLogOut], tags=["Audit Logs"])
def list_audit_logs(limit: int = 100, offset: int = 0, db: Session = Depends(get_db), _user: User = Depends(require_roles(*AUDIT_READ))):
    limit = min(max(limit, 1), 500)
    offset = max(offset, 0)
    return db.scalars(select(AuditLog).where(AuditLog.organization_id == _user.organization_id).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).offset(offset).limit(limit)).all()

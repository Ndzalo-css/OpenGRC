# Khula Control Point

Khula Control Point is a Governance, Risk & Compliance workspace with a React dashboard, a FastAPI backend, PostgreSQL storage, and role-based workflows for risks, controls, findings, evidence, and reviews.

## Current status

See [USER_GUIDE.md](USER_GUIDE.md) for instructions for everyday users and administrators.

- [x] Development environment with Docker Compose
- [x] FastAPI API with health endpoint
- [x] PostgreSQL service and database health check
- [x] React + Vite light dashboard shell
- [x] Authentication and user roles
- [x] Organisation-aware record storage and department scoping
- [x] Scoped user access grants with allow, deny, and expiry
- [x] ITGC/control register
- [x] Risk register (CRUD, scoring and filtering)
- [x] Evidence management
- [x] In-app Word and PDF editing with shared collaboration
- [x] Audit findings and remediation
- [x] Reporting
- [x] Workflow tasks, due reminders, and review approvals
- [x] Versioned database migrations and scheduled email reminders

The database seeds a `KHULA` organisation and attaches users, departments, GRC records, evidence, and audit logs to it. The application currently runs in a single organisation context; the organisation keys and organisation-scoped department/reference uniqueness provide a foundation for future multi-organisation operation. See the Organisation and department access section in [USER_GUIDE.md](USER_GUIDE.md) for managing access exceptions.

## Requirements (Windows)

Install:
- Docker Desktop (with the WSL 2 backend enabled)
- Git for Windows
- Visual Studio Code (recommended)

You do not need to install Python, Node.js, or PostgreSQL locally when using Docker Compose.

## Run locally

Open PowerShell in the `OpenGRC` folder:

```powershell
Copy-Item .env.example .env
docker compose up --build
```

When the containers are ready:
- Frontend: http://localhost:5173
- API documentation: http://localhost:8000/docs
- API health: http://localhost:8000/api/health
- Shared Word/PDF editor: available from the Evidence page (ONLYOFFICE Docs on port 8082)

Stop the application:

```powershell
docker compose down
```

## Run backend scripts

Put project scripts in `backend/scripts/`. The backend management runner loads Khula Control Point's settings, database, and models before running a script:

```powershell
docker compose exec backend python manage.py run scripts/list_controls.py
```

Pass arguments after `--` when a script needs them:

```powershell
docker compose exec backend python manage.py run scripts/my_task.py -- --dry-run
```

Open an interactive Python shell with the models and database session factory ready:

```powershell
docker compose exec backend python manage.py shell
```

Use `SessionLocal()` in scripts to open a database session. The example `backend/scripts/list_controls.py` prints the current control inventory.

Database setup and user accounts are also available as commands:

```powershell
docker compose exec backend python manage.py migrate
docker compose exec backend python manage.py createsuperuser
docker compose exec backend python manage.py createuser --role Viewer
```

`createsuperuser` creates an Admin. `createuser` defaults to Viewer; use `--role "Control Owner"`, `--role Auditor`, or another supported role as needed. Both account commands prompt for a password without echoing it and require at least 12 characters. You can pass `--email` and `--name` to prefill those prompts.

Stop and remove the development database volume (this permanently deletes local database data):

```powershell
docker compose down -v
```

## Run without Docker (optional)

Backend:
```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:DATABASE_URL = "postgresql+psycopg://opengrc:opengrc_dev_password@localhost:5432/opengrc"
py manage.py migrate
uvicorn app.main:app --reload
```

The optional local backend command assumes PostgreSQL is already running and reachable with the connection string above.

Frontend (in a second PowerShell window):
```powershell
cd frontend
npm install
npm run dev
```

## Project layout

```text
OpenGRC/
â”œâ”€â”€ backend/
â”‚   â”œâ”€â”€ app/
â”‚   â”‚   â”œâ”€â”€ core/config.py
â”‚   â”‚   â”œâ”€â”€ db/session.py
â”‚   â”‚   â””â”€â”€ main.py
â”‚   â”œâ”€â”€ Dockerfile
â”‚   â””â”€â”€ requirements.txt
â”œâ”€â”€ frontend/
â”‚   â”œâ”€â”€ src/
â”‚   â”‚   â”œâ”€â”€ App.jsx
â”‚   â”‚   â”œâ”€â”€ main.jsx
â”‚   â”‚   â””â”€â”€ styles.css
â”‚   â”œâ”€â”€ Dockerfile
â”‚   â”œâ”€â”€ index.html
â”‚   â”œâ”€â”€ package.json
â”‚   â””â”€â”€ vite.config.js
â”œâ”€â”€ .env.example
â”œâ”€â”€ .gitignore
â”œâ”€â”€ docker-compose.yml
â””â”€â”€ LICENSE
```

## Security notes

This remains a development GRC workspace. The included database credentials are for local development only. Before public deployment, configure secrets securely, enable secure cookies over HTTPS, add login rate limiting, review upload and backup controls, and complete security testing. Do not store real audit evidence or confidential company information in this starter.

## Contributing

Contributions are welcome. Please open an issue to discuss substantial changes before submitting a pull request. See `CONTRIBUTING.md` (to be added as the project grows).

## License

MIT. See `LICENSE`.


## Phase 2: Risk Register

The risk register supports create, read, update and delete operations, text search and status filtering. Inherent score is likelihood Ã— impact on a 1â€“5 scale. Default bands: Very low (1â€“4), Low (5â€“9), Medium (10â€“14), High (15â€“19), Very high (20â€“25). Confirm these thresholds against your organisation's approved risk methodology before operational use.

API: `GET/POST /api/risks`, `GET/PUT/DELETE /api/risks/{risk_id}`.

This remains a development release. Before production use, complete deployment security review, backup restore drills, login rate limiting, and organisation-specific risk methodology configuration.

## Phase 3: ITGC Control Management

The ITGC module provides a control inventory with unique references, descriptions, objectives, owners, classifications, control types, and assessment frequencies. Controls can be created, edited, searched, filtered, and deleted. Assessment status, evidence requirements, assessment notes, and effectiveness ratings are stored with each control. A rating is required when a control is marked Assessed.

On first startup with an empty control inventory, the API adds six clearly labelled starter examples (AC-001, AC-002, CM-001, CM-002, IT-001, and IT-002). These examples begin as Not Assessed and are not assertions that the controls are implemented in an organisation. The examples can be edited or deleted like other controls; deleted examples are not restored on later restarts.

API: `GET/POST /api/controls`, `GET/PUT/DELETE /api/controls/{control_id}`.

## Phase 4: Evidence, Findings, and Reporting

Audit findings support unique references, severity, status, owners, due dates, remediation plans, and links to controls or risks. Evidence records support file upload, metadata editing, download, deletion, and links to controls or findings. Uploads are limited to 20 MB and common document, spreadsheet, presentation, image, CSV, and text file types. Word (`.docx`) and PDF evidence can be edited in the embedded ONLYOFFICE Docs service, with co-editing and saved file versions. Files are stored in the local `backend/uploads` directory, which is excluded from Git.

The Reports page summarizes live risk, control, finding, and evidence counts. CSV exports are available for each register; evidence exports include file metadata, not the file contents.

API: `GET/POST /api/findings`, `GET/PUT/DELETE /api/findings/{finding_id}`; `GET/POST /api/evidence`, `GET/PUT/DELETE /api/evidence/{evidence_id}`, `GET /api/evidence/{evidence_id}/download`; `GET /api/reports/summary`, `GET /api/reports/export?dataset=risks|controls|findings|evidence`.

## Phase 5: Authentication and Access Control

Khula Control Point uses database-backed sessions in an HttpOnly, SameSite=Lax cookie, with CSRF tokens required for state-changing requests. Passwords are stored as scrypt hashes. Roles are Admin, Auditor, Control Owner, and Viewer. The API enforces permissions independently of the UI: viewers can read registers and reports; auditors can manage risks, controls, findings, and evidence; control owners can update assigned controls and findings and manage linked evidence; administrators can manage all records, users, and workspace settings. Only administrators can delete business records. Audit logs capture sign-ins, record changes, evidence downloads, report exports, user administration, and workspace settings changes.

To create the first administrator, set `INITIAL_ADMIN_EMAIL` and a unique `INITIAL_ADMIN_PASSWORD` of at least 12 characters in your local `.env`, then restart the backend. The account is created only if the user table is empty. The password is never stored in source control; later password resets are done by an administrator from User Management. Set `COOKIE_SECURE=true` when serving the app over HTTPS. Local development uses HTTP and therefore defaults this setting to false.

API: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `GET /api/auth/status`; administrator-only `GET/POST /api/users`, `GET/PUT/DELETE /api/users/{user_id}`, and `GET/PUT /api/settings`; Admin/Auditor `GET /api/audit-logs`.

## Phase 6: Workflow and Reviews

Controls and findings support owner-facing due dates and reviewer assignment. Control Owners can submit completed assessments or remediated findings for review. The assigned Admin or Auditor can approve a submission or request changes with notes; requested changes return the item to the owner's task queue. The My Tasks page shows assigned work, pending reviews, overdue items, and items due within seven days. In-app task reminders refresh once a minute while the workspace is open.

Owner assignments use the user's full name and must match the Control Owner account name for items to appear in that person's task queue. Phase 7 adds daily email digests for overdue and upcoming work.

API: `GET /api/tasks`, `GET /api/reviewers`, and `POST /api/workflow/{control|finding}/{record_id}/decision`.

## Phase 7: Notifications and Production Readiness

Alembic tracks database revisions. Compose runs `python manage.py migrate` before starting the API, and the same command can be run manually. Create revisions with `python manage.py makemigrations --message "describe the schema change"`; inspect them with `python manage.py showmigrations` and `python manage.py db-current`. The baseline revision safely adopts existing tables and creates missing ones. Restore a database backup to roll back; the baseline and workflow-history revisions intentionally do not drop business data.

The notification worker checks once an hour and sends one daily plain-text digest per active user when email reminders are enabled in Settings. The digest covers overdue and upcoming owned assessments, finding remediation, and assigned reviews. SMTP credentials are read from environment variables and are never returned to the UI. Reminders default to disabled. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SENDER`, and (if required) `SMTP_USERNAME`/`SMTP_PASSWORD` in `.env`, restart Compose, then enable reminders in Settings. `SMTP_STARTTLS=true` is the default for submission on port 587. Failed messages are recorded and retried on later hourly checks.

Back up the PostgreSQL database before deployment or migrations. In PowerShell, create a local dump with:

```powershell
New-Item -ItemType Directory -Force backups | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > "backups/opengrc-$stamp.sql"
```

Keep `backups/` private and outside source control. For a restore, stop the API and notification worker, then pipe a reviewed dump into `psql` in the database container. Validate the restored database before restarting the application. Use a managed secret store, HTTPS reverse proxy, persistent protected database storage, and an external backup destination for shared deployments.

# OpenGRC

An open-source Governance, Risk & Compliance toolkit. OpenGRC is at the foundation stage: this first release provides a runnable development environment, a light dashboard shell, a FastAPI backend, and PostgreSQL connectivity.

## Current status

- [x] Development environment with Docker Compose
- [x] FastAPI API with health endpoint
- [x] PostgreSQL service and database health check
- [x] React + Vite light dashboard shell
- [x] Authentication and user roles
- [x] ITGC/control register
- [x] Risk register (CRUD, scoring and filtering)
- [x] Evidence management
- [x] Audit findings and remediation
- [x] Reporting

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

Stop the application:

```powershell
docker compose down
```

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
├── backend/
│   ├── app/
│   │   ├── core/config.py
│   │   ├── db/session.py
│   │   └── main.py
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── styles.css
│   ├── Dockerfile
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── .env.example
├── .gitignore
├── docker-compose.yml
└── LICENSE
```

## Security notes

This is a development starter, not a production-ready GRC platform. The included database credentials are for local development only. Before any public or production deployment, configure secrets securely, enable secure cookies over HTTPS, add login rate limiting, review upload and backup controls, add database migrations, and complete security testing. Do not store real audit evidence or confidential company information in this starter.

## Contributing

Contributions are welcome. Please open an issue to discuss substantial changes before submitting a pull request. See `CONTRIBUTING.md` (to be added as the project grows).

## License

MIT. See `LICENSE`.


## Phase 2: Risk Register

The risk register supports create, read, update and delete operations, text search and status filtering. Inherent score is likelihood × impact on a 1–5 scale. Default bands: Low (1–5), Medium (6–11), High (12–19), Critical (20–25). Confirm these thresholds against your organisation's approved risk methodology before operational use.

API: `GET/POST /api/risks`, `GET/PUT/DELETE /api/risks/{risk_id}`.

This remains a development release. Before production use, add authentication/authorization, audit trails, database migrations, backups, security testing and organisation-specific risk methodology configuration.

## Phase 3: ITGC Control Management

The ITGC module provides a control inventory with unique references, descriptions, objectives, owners, classifications, control types, and assessment frequencies. Controls can be created, edited, searched, filtered, and deleted. Assessment status, evidence requirements, assessment notes, and effectiveness ratings are stored with each control. A rating is required when a control is marked Assessed.

On first startup with an empty control inventory, the API adds six clearly labelled starter examples (AC-001, AC-002, CM-001, CM-002, IT-001, and IT-002). These examples begin as Not Assessed and are not assertions that the controls are implemented in an organisation. The examples can be edited or deleted like other controls; deleted examples are not restored on later restarts.

API: `GET/POST /api/controls`, `GET/PUT/DELETE /api/controls/{control_id}`.

## Phase 4: Evidence, Findings, and Reporting

Audit findings support unique references, severity, status, owners, due dates, remediation plans, and links to controls or risks. Evidence records support file upload, metadata editing, download, deletion, and links to controls or findings. Uploads are limited to 20 MB and common document, spreadsheet, presentation, image, CSV, and text file types. Files are stored in the local `backend/uploads` directory, which is excluded from Git.

The Reports page summarizes live risk, control, finding, and evidence counts. CSV exports are available for each register; evidence exports include file metadata, not the file contents.

API: `GET/POST /api/findings`, `GET/PUT/DELETE /api/findings/{finding_id}`; `GET/POST /api/evidence`, `GET/PUT/DELETE /api/evidence/{evidence_id}`, `GET /api/evidence/{evidence_id}/download`; `GET /api/reports/summary`, `GET /api/reports/export?dataset=risks|controls|findings|evidence`.

## Phase 5: Authentication and Access Control

OpenGRC uses database-backed sessions in an HttpOnly, SameSite=Lax cookie, with CSRF tokens required for state-changing requests. Passwords are stored as scrypt hashes. Roles are Admin, Auditor, Control Owner, and Viewer. The API enforces permissions independently of the UI: viewers can read registers and reports; auditors can manage risks, controls, findings, and evidence; control owners can update controls assigned to their user name and manage linked evidence; administrators can manage all records, users, and workspace settings. Only administrators can delete business records. Audit logs capture sign-ins, record changes, evidence downloads, report exports, user administration, and workspace settings changes.

To create the first administrator, set `INITIAL_ADMIN_EMAIL` and a unique `INITIAL_ADMIN_PASSWORD` of at least 12 characters in your local `.env`, then restart the backend. The account is created only if the user table is empty. The password is never stored in source control; later password resets are done by an administrator from User Management. Set `COOKIE_SECURE=true` when serving the app over HTTPS. Local development uses HTTP and therefore defaults this setting to false.

API: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `GET /api/auth/status`; administrator-only `GET/POST /api/users`, `GET/PUT/DELETE /api/users/{user_id}`, and `GET/PUT /api/settings`; Admin/Auditor `GET /api/audit-logs`.

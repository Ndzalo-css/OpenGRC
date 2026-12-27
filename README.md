# OpenGRC

An open-source Governance, Risk & Compliance toolkit. OpenGRC is at the foundation stage: this first release provides a runnable development environment, a light dashboard shell, a FastAPI backend, and PostgreSQL connectivity.

## Current status

- [x] Development environment with Docker Compose
- [x] FastAPI API with health endpoint
- [x] PostgreSQL service and database health check
- [x] React + Vite light dashboard shell
- [ ] Authentication and user roles
- [ ] ITGC/control register
- [ ] Risk register
- [ ] Evidence managementa
- [ ] Audit findings and remediation
- [ ] Reporting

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

This is a development starter, not a production-ready GRC platform. The included database credentials are for local development only. Before any public or production deployment, configure secrets securely, add authentication and authorization, enforce upload controls, add audit logging, and complete security testing. Do not store real audit evidence or confidential company information in this starter.

## Contributing

Contributions are welcome. Please open an issue to discuss substantial changes before submitting a pull request. See `CONTRIBUTING.md` (to be added as the project grows).

## License

MIT. See `LICENSE`.

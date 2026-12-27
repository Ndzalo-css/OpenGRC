# OpenGRC User Guide

This guide explains how to use OpenGRC to manage risks, IT controls, audit findings, evidence, and reviews.

## Start OpenGRC

From the project folder, start the application:

```powershell
docker compose up --build -d
```

Open [http://localhost:5173](http://localhost:5173) in your browser and sign in.

If no administrator account has been created yet, create one from PowerShell:

```powershell
docker compose exec backend python manage.py createsuperuser
```

Enter your name, email, and a password of at least 12 characters. Password entry is hidden. If you already have an Admin account, sign in with that account instead.

## Roles and access

| Role | What you can do |
| --- | --- |
| **Admin** | Manage users and settings, maintain all registers, review submissions, and view audit logs. |
| **Auditor** | Maintain risks, controls, findings, and evidence; review items assigned to you; view audit logs. |
| **Control Owner** | Update controls and findings assigned to you, upload linked evidence, and submit completed work for review. |
| **Viewer** | Read the registers and reports. |

Admins can create accounts from **Users**. Assign each account the role that matches its responsibilities.

## Dashboard

The **Dashboard** summarizes controls, findings, and risks. Use the filters to narrow the view. Use **Open Tasks**, **Pending Reviews**, or **Reports** to move to the related area.

Some metrics show a dash until there is enough assessment or finding history to calculate them.

## Risk register

Admins and Auditors can:

1. Open **Risk register** and choose **Add risk**.
2. Enter a title, category, owner, likelihood, impact, and treatment.
3. Save the record. Open an existing risk to edit it; use the search box and status filter to find records.

The inherent score is likelihood multiplied by impact. Confirm the rating bands with your organisation’s approved risk method before relying on them.

## ITGC controls

The starter controls (AC-001, AC-002, CM-001, CM-002, IT-001, and IT-002) are examples. Review and tailor them before using them as organisational controls.

Admins and Auditors can add or edit controls. Set the control owner, due date, and an active Admin or Auditor as reviewer. **The owner name must match the full name on that person’s user account** for the control to appear in their task list.

A Control Owner opens **ITGC controls**, edits an assigned control, records assessment notes and evidence, and selects **Assessed** with an effectiveness rating. Saving a completed assessment submits it for review. The assigned reviewer can approve it or request changes.

## Audit findings

Admins and Auditors create findings with a unique reference such as `AF-001`. Add the finding owner, due date, remediation plan, and reviewer. Use the same exact-name rule as control assignments.

The Control Owner updates the remediation plan and status. When the work is complete, set the status to **Remediated** and save to submit it for review. The reviewer can approve it, which closes the finding, or request changes, which returns it to **In Progress**.

## My Tasks and reviews

Open **My Tasks** to see your assigned assessments, remediation work, and reviews. Items that are overdue or due within the configured reminder period are marked. The task list refreshes while OpenGRC is open.

For a review task, choose **Approve** or **Request changes**. Add notes when requesting changes so the owner knows what to address. An Admin can see all pending reviews; Auditors see reviews assigned to them.

## Evidence

Open **Evidence** to upload supporting files and link them to a control or finding. The current upload limit is 20 MB. Supported file types include PDF, text, CSV, PNG/JPG, DOCX, XLSX, and PPTX. Use a clear title and description so reviewers can understand what the file supports.

Evidence files are stored in the backend upload directory. Keep access to the host and its backups restricted because evidence may contain sensitive information.

## Reports and audit logs

**Reports** summarizes live register data and provides CSV exports. Evidence exports contain file details, not the files themselves.

Admins and Auditors can open **Audit Logs** to review recorded sign-ins, record changes, review decisions, evidence downloads, exports, user administration, and settings changes.

## Email reminders

In-app task reminders work without email configuration. Email reminders are off by default.

To enable email reminders, an administrator or system operator must:

1. Configure `SMTP_HOST`, `SMTP_PORT`, and `SMTP_SENDER` in the private local `.env` file. Add `SMTP_USERNAME` and `SMTP_PASSWORD` if the provider requires authentication. Do not send these secrets in chat or commit them to Git.
2. Restart the Compose services so the worker loads the SMTP settings:

   ```powershell
   docker compose up -d
   ```

3. Open **Settings**, choose the reminder window, turn on **Email reminders**, and save.

The worker checks hourly and sends at most one daily digest per active user. Digests include overdue and upcoming assigned work. Failed attempts are recorded and retried on later checks. Recent delivery status appears in **Settings**.

## Users and workspace settings

Admins can create or edit accounts in **Users**. An Admin can also use the backend command line if needed:

```powershell
docker compose exec backend python manage.py createuser --role Viewer
```

Replace `Viewer` with `Auditor` or `"Control Owner"` as needed. The command prompts for the account details and a hidden password.

In **Settings**, an Admin can set the workspace name, view session settings, and configure reminder preferences. SMTP passwords are not displayed in the app.

## Troubleshooting

- **The page does not load:** check that Docker Desktop is running, then run `docker compose ps` from the project folder.
- **The API or database is unavailable:** check `docker compose logs backend` and `docker compose logs db`.
- **A task is missing:** verify the record owner exactly matches the full name on the user account, and check the record’s status and due date.
- **Email reminders cannot be enabled:** confirm that `SMTP_HOST` and `SMTP_SENDER` are set in `.env`, then restart Compose.
- **You cannot edit a record:** your role may not have permission; ask an Admin to check your account role and record assignment.

To stop the app without deleting its local database, run:

```powershell
docker compose down
```

Avoid `docker compose down -v` unless you intend to delete the local database volume and its records.

# Khula Control Point User Guide

This guide explains how to use Khula Control Point to manage risks, IT controls, audit findings, evidence, and reviews.

## Start Khula Control Point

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
| **Super Administrator** | Manage users, organisation access, settings, records, and audit logs. |
| **GRC Manager** | Oversee organisation-wide GRC records, departments, users, reviews, and access grants. |
| **Department Manager** | Manage GRC records within assigned departments. |
| **GRC Officer** | Coordinate risk and compliance work within authorised department scope. |
| **Contributor / Owner** | Work on records assigned through one or more responsibilities listed below. |
| **Auditor** | Perform assurance work, test controls, manage findings, and review submissions. |
| **Viewer** | Read-only access to authorised dashboards, records, and reports. |

These are the seven system roles. Users can hold multiple system roles and belong to multiple departments. When a user has **Contributor / Owner**, assign one or more responsibilities separately: **Control Owner**, **Risk Owner**, **Control Performer**, **Remediation Owner**, and **Evidence Contributor**. Responsibilities describe the work assigned to a person; they are not additional system roles.

## Organisation and department access

The workspace starts with the **KHULA Control Point** organisation. Super Administrators and GRC Managers can update its name, code, legal name, and description from **Organisation**. Users, departments, risks, controls, findings, evidence, and audit logs are stored with an organisation ID. The current UI operates in one organisation context.

GRC Managers and Super Administrators can add departments and manage user membership from **Departments** and **Users**. A user may belong to more than one department. Department Managers see records for their assigned departments; record owners can see records assigned to them. GRC Managers, Super Administrators, Auditors, and Viewers have organisation-wide read visibility. Record creation and updates still follow the selected role and department scope.

Use **Access grants** for a specific exception. Choose a user, permission, scope (organisation, department, or one record), and allow or deny. A deny overrides the user’s normal access for that permission. Grants can expire and can be revoked from the same page. The grant history records who created or revoked each rule.

## Dashboard

The **Dashboard** summarizes controls, findings, and risks. Use the filters to narrow the view. Use **Open Tasks**, **Pending Reviews**, or **Reports** to move to the related area.

Some metrics show a dash until there is enough assessment or finding history to calculate them.

## Risk register

Admins and Auditors can:

1. Open **Risk register** and choose **Add risk**.
2. Enter a title, category, likelihood, impact, and treatment, then select an active user with the **Risk Owner** responsibility.
3. Save the record. Open an existing risk to edit it; use the search box and status filter to find records.

The risk owner is linked to their user account, so the same person can own risks and controls. For a risk treated by **Mitigate**, the owner sees **Add mitigation plan and implementation date** in **My Tasks** until both are recorded. Open the task, edit the risk, describe the actions that will reduce the risk, and set the target implementation date. Record residual likelihood and impact after treatment, set a reassessment date, and add owned treatment milestones with their own due dates. When reassessment is due within seven days, the owner gets a **Review risk** task. They record updated residual likelihood and impact, explain what changed and whether controls are working, choose the next review date, and submit. Each submission is retained in reassessment history and the task is rescheduled for the new date. Choosing **Accept** requires an authorised reviewer; the acceptance appears in their task list and must be approved.

The inherent and residual scores are likelihood multiplied by impact. The Risk register matrix plots inherent likelihood against impact; select a cell or a severity in the legend to filter the register. Each row shows both inherent and residual scores and bands. Defaults are Very low (1â€“4), Low (5â€“9), Medium (10â€“14), High (15â€“19), and Very high (20â€“25). Confirm these thresholds with your organisation's approved risk method before relying on them.

## ITGC controls

The starter controls (AC-001, AC-002, CM-001, CM-002, IT-001, and IT-002) are examples. Review and tailor them before using them as organisational controls.

Admins and Auditors can add or edit controls. Set the control owner, due date, and an active Admin or Auditor as reviewer. **The owner name must match the full name on that personâ€™s user account** for the control to appear in their task list.

Control Owners remain accountable for controls. In a control record, GRC staff can assign one or more separate **Control Performers**. Performers see assigned controls in **My Tasks**, record assessment notes and evidence, and submit an effectiveness rating. Control Owners can also complete assessments. Saving an assessment submits it for review; the assigned reviewer can approve it or request changes. Assigned owners and performers cannot approve their own control assessment.

## Audit findings

Admins and Auditors create findings with a unique reference such as `AF-001`. Record the audit source and period, observation, criteria, cause, impact, recommendation, and management response. Link as many risks and controls as apply. Attach the original auditor report and assign the finding to multiple active Control Owner accounts. Saving the finding publishes it to those staff members' workspaces and tasks. The original report remains an attachment; the shared response document is edited in Khula Control Point.

Assigned Control Owners can edit the shared response document and remediation plan, create remediation actions with individual owners and due dates, update action status, and attach supporting evidence. The document autosaves and syncs with other open sessions. If two people edit at once, Khula Control Point detects a version conflict and lets the user load the latest text or keep their draft. Document versions identify the editor and time; older versions can be restored as a new version. When work is marked **Remediated**, the reviewer signs off against the submitted document version. Approval closes the finding; requested changes return it to **In Progress**.

Open **Reports** and choose **Open audit pack** for a print-ready findings report with responses, actions, links, evidence, and review status. Use the browser print dialog to print it or save it as PDF.

## My Tasks and reviews

Open **My Tasks** to see your assigned assessments, remediation work, and reviews. Items that are overdue or due within the configured reminder period are marked. The task list refreshes while Khula Control Point is open.

For a review task, choose **Approve** or **Request changes**. Add notes when requesting changes so the owner knows what to address. An Admin can see all pending reviews; Auditors see reviews assigned to them.

## Evidence

Open **Evidence** to upload supporting files and link them to a control or finding. The current upload limit is 20 MB. Supported file types include PDF, text, CSV, PNG/JPG, DOCX, XLSX, and PPTX. Use a clear title and description so reviewers can understand what the file supports.

For an attached Word (`.docx`) or PDF report, choose **Edit in Khula Control Point** to open the document editor. Assigned Control Owners, Auditors, and Admins can edit together in real time. Saves return to the evidence record; the original upload and each saved version remain available in the editor's version list. Other evidence formats remain downloadable attachments.

Evidence files are stored in the backend upload directory. Keep access to the host and its backups restricted because evidence may contain sensitive information.

The editor runs as the ONLYOFFICE Docs service on port `8082`. For a deployment beyond a local machine, set `ONLYOFFICE_PUBLIC_URL` to the address browsers can reach, `OPENGRC_INTERNAL_URL` to the backend address ONLYOFFICE can reach, and `ONLYOFFICE_JWT_SECRET` to the same long random value used by the Docs service. Use HTTPS for both public services.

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

Replace `Viewer` with one of the seven system roles as needed. Assign Contributor / Owner responsibilities from User Management after creating the account. The command prompts for the account details and a hidden password.

In **Settings**, an Admin can set the workspace name, view session settings, and configure reminder preferences. SMTP passwords are not displayed in the app.

## Troubleshooting

- **The page does not load:** check that Docker Desktop is running, then run `docker compose ps` from the project folder.
- **The API or database is unavailable:** check `docker compose logs backend` and `docker compose logs db`.
- **A task is missing:** verify the record owner exactly matches the full name on the user account, and check the recordâ€™s status and due date.
- **Email reminders cannot be enabled:** confirm that `SMTP_HOST` and `SMTP_SENDER` are set in `.env`, then restart Compose.
- **You cannot edit a record:** your role may not have permission; ask an Admin to check your account role and record assignment.

To stop the app without deleting its local database, run:

```powershell
docker compose down
```

Avoid `docker compose down -v` unless you intend to delete the local database volume and its records.

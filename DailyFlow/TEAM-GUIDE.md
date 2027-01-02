# DailyFlow teams and projects

## First use

1. Sign in as an existing admin. Open **Team Management**. Five default teams appear without changing the existing accounts. The first team save persists the roster in Firestore.
2. Open each team → **Edit team**. Check suggested matches against the account emails before confirming. For missing matches, create the user under **Directory → Interns → Add User**, select their account in the team editor and clear the corresponding pending name. Choose a leader and save. A pending name is a reminder only. It grants no access and does not count as an active account. A member chosen as leader keeps a member login. In My team, open the team and choose Assign task. Use Add another task to split work and save the assignments together. Each project task must go to a current participant. Open Tasks you assigned to check progress.
3. Open the team → **New project**. Set dates, priority and participants. Choose optional files. The project saves before files upload. If a file fails, open the saved project to retry remaining files. Use **Assign task** in a project or select a project from the usual task form. Standalone tasks continue to work. The assigned date is the start date. All active members of this team can open My team → Projects → Shared files, including those without tasks in that project. Only admins can upload, replace and delete.
4. For temporary suspension, use Manage → deactivate. Archive disables and hides the account but retains its history. Permanent deletion requires a second confirmation and is blocked for referenced users. Reassign open tasks before removing an active member from a team. Review old project assignments before adding former members back.

## Data and refresh

- organization/teams stores a version and teams with id, name, leaderId, memberIds and pending names. Membership is exclusive. Saves check the prior Firestore update time.
- projects/{id} stores teamId, memberIds, title, description, priority, startDate, endDate and updatedAt.
- project_documents/{id} stores projectId, ordered chunk IDs, original sanitized name, extension, size, uploadedBy and uploadedAt. New files use project_file_parts/{id} with up to 768 KiB of bytes per part. A single Firestore batch changes metadata and parts. Downloads read parts on demand. Deletion removes all parts. Files share Firestore quotas with application data. Use authenticated downloads. PDF, PNG and JPG also support preview. Office and ZIP files download. Maximum 5 MiB per file. Format checks are not malware scanning.
- users gains optional removedAt. Existing tasks gain optional teamId, projectId and lastSubmission. Existing task_updates and feedback remain. Member changes atomically write history and current percentage. No seed reset or record rewrite is required.
- Team views refresh every 15 seconds and on focus. Compute each active member's mean across current assigned project tasks, then average those means including zero for no work. Use only that project's tasks for a project. Pending names, former and inactive members do not count. The overview averages projects equally. Task history is never counted as extra tasks. Standalone tasks contribute only to personal and existing reports.

## API changes

Use the existing Firebase bearer token under /api. Admin includes legacy manager.

| Method and route | Access and purpose |
|---|---|
| GET /teams | Admin sees all. Members see their team, aggregate performance and their own project work. All active team members receive document metadata. Project details remain restricted. |
| POST /teams, PUT /teams/{id} | Admin saves name, memberIds, leaderId, pending and current version. |
| POST /projects, PUT /projects/{id} | Admin creates or edits a project in its team. |
| POST /projects/{id}/documents | Admin sends multipart field file. Repeat per file. |
| GET /projects/{id}/documents/{fileId} | Admin or active team member. Optional ?view=1 for previews. |
| PUT or DELETE /projects/{id}/documents/{fileId} | Admin replaces or removes a file. |
| DELETE /members/{uid} | Admin archives. For permanent deletion include ?permanent=true and X-Confirm-Delete matching the UID. |
| POST /tasks, PUT /tasks/{id} | Optional projectId. API derives teamId and validates assignment. |
| POST /tasks/{id}/updates | Owner submits integer progress 0–100 and explanation. Server derives status. |

## Run and configure

From DailyFlow/backend create and activate a Python 3.12 virtual environment. Run `pip install -r requirements.txt`, copy .env.example to .env and point FIREBASE_CREDENTIALS_PATH to a protected Admin SDK key. Use a fresh credential, never a key shared in chat. Only for legacy Cloud Storage files, configure FIREBASE_STORAGE_BUCKET with the actual bucket name, without gs://. Start with `python run.py`. Run `python -m pytest -q` with fake services.

From DailyFlow/frontend run `npm ci`, configure .env.local from .env.example with the web app values and API URL, then `npm run dev`. Verify with `npm run build`. The existing Vercel and Render roots stay unchanged.

Enable Firebase Email/Password and Firestore. New uploads require only Firestore. Check direct client access is denied for project_documents and project_file_parts before uploading confidential data. The web app uses Flask for all data. The included rules deny direct client access. **Review any other clients and back up live rules first**. From DailyFlow with an authenticated Firebase CLI, publish `firebase deploy --only firestore:rules --project dailyflow-2f934` and, once Storage is ready, `firebase deploy --only storage --project dailyflow-2f934`. No new composite index required. Git deployment alone does not publish these rules.

## Acceptance checks with test accounts

- Admin: create a team, reject duplicate membership, edit its leader, add two projects and assign tasks. Test upload, replacement, download, deletion, bad extension and oversized file. Verify self-removal is blocked and an account with history can only be archived.
- Leader using a member account: compare team percentages and check that user management, file changes and another person's edits are forbidden. Check files on an unassigned project in your team are visible. Verify removal from the team revokes downloads.
- Member: submit 0, 1, 99 and 100 with explanations. Check status, timeline and refreshed dashboard. Set four members to 80, 60, 40 and 20 in a single project and verify 50%. Add a fifth active member with no work and verify 40%. Check other projects remain independent. Confirm deactivated users cannot fetch data.

## File inventory
- New — `TEAM-GUIDE.md`
- Modified — `backend/.env.example`
- Modified — `backend/app/__init__.py`
- New — `backend/app/routes/documents.py`
- Modified — `backend/app/routes/members.py`
- Modified — `backend/app/routes/tasks.py`
- New — `backend/app/routes/teams.py`
- Modified — `backend/app/services/firebase_service.py`
- Modified — `backend/tests/test_api.py`
- New — `backend/tests/test_teams.py`
- New — `firebase.json`
- Modified — `firebase/firestore.rules`
- New — `firebase/storage.rules`
- Modified — `frontend/src/App.jsx`
- Modified — `frontend/src/components/AssignTaskModal.jsx`
- Modified — `frontend/src/components/QuickUpdateModal.jsx`
- Modified — `frontend/src/layouts/DashboardLayout.jsx`
- Modified — `frontend/src/pages/ManagerDashboard.jsx`
- Modified — `frontend/src/pages/ManagerMembersPage.jsx`
- Modified — `frontend/src/pages/MemberDashboard.jsx`
- Modified — `frontend/src/pages/TaskDetailPage.jsx`
- New — `frontend/src/pages/Teams.jsx`

## Attendance

Open Attendance as an admin, choose a date in India Standard Time, select each person's status and save changes. Choose Unmarked to clear an entry. Click a name for the monthly calendar. All active accounts appear, including admins and people without teams. New dates start unmarked. Future dates cannot be edited.

Members see their own attendance. Leads can view the team register and mark attendance for themselves and their active teammates. Admins can edit across teams and mark the leads. The API stores one versioned register per date in Firestore under attendance/YYYY-MM-DD. If another admin saves first, reload and reapply your changes.

Choose Weekly for Monday through Sunday or Monthly for a calendar month. The date picker selects the period. The arrows move one period at a time. Totals count calendar days up to today for the current roster. Unmarked is separate from absence. Members see only their own totals.

## Removing work

Admins can delete a task from its team project or the Tasks list. This also removes its progress history and feedback. Inside a project, Delete project asks for confirmation with task and file counts before removing the project, linked work and shared documents. If the project is too large for one database batch or has legacy Storage files, remove those files or tasks individually first. The team and unrelated work remain.

## Leave and permissions

Sign in and open Leave & permissions. Choose leave dates or a date with departure and return times in India. The requester and designated manager can see requests. The current team lead can also see and decide pending requests for their other teammates. A lead’s own requests and requests without an active lead route to the manager. Approval and decline are final. Approved full-day leave automatically takes precedence in Attendance for every date in the inclusive range. Outside permissions and declined requests leave the register unchanged. After archiving, only the employee ID and dates remain for attendance.

For a deployed web app, choose Connect Gmail → Web app URL. Paste the Google Apps Script URL ending in /exec and verify. If doPost is missing, use Copy web app script, replace the entire Code.gs file and deploy a new version. A successful connection replaces the previous method. Remove the old timer if switching from the private script.

The manager opens Leave & permissions → Connect Gmail → Copy private script. Create a new standalone Apps Script project under the manager Google account. Replace all starter code and save. Select connectDailyFlow, run once and review the requested permissions. Keep the project private. No web app deployment is needed. After the execution log confirms setup, use Check connection in DailyFlow. Retry email queues a previously unsent decision. New messages are checked every five minutes. Submitted means MailApp accepted the message.

Remove the checkDailyFlow trigger in Google Apps Script to stop checks. To invalidate old script credentials, rotate DAILYFLOW_MAIL_SECRET on Render, redeploy, then repeat setup. Archive any unused public Gmail web app deployment.

## Company projects and directory

The designated manager can create or update project cards, set an HTTPS deployment URL, and write or import README notes. Signed-in users can view the projects and download README.md. Keep private credentials out of all fields.

Directory → Interns shows existing accounts with their original roles. Choose Add User to create a login, Manage to edit an account or Assign Task to delegate work. Admins can also use Add contact for an entry without a login. Intern contacts with a matching email appear on the account card. Legacy managers retain account access only.

## Manager setup for Gmail, Sheets and Drive

In Leave & permissions, expand **Gmail approvals, Sheets & Drive**. Keep the existing Gmail sender. Use the PMK manager account and a separate standalone Apps Script project. Never share the editor, generated code or Script Properties.

1. Create the project. Enable the manifest in Project Settings. Replace the two files using the matching copy buttons and save. Run connectWorkspace within 30 minutes. Install the Workspace add-on through Test deployments. Reload Gmail and open the PMK DailyFlow panel on an original request message. Verify the details before choosing Approve or Reject. Decisions are final. The original sender handles the decision email.
2. Deploy the new project as a web app executing as the manager with Anyone access. Enter its /exec URL in DailyFlow. Review the retention checkbox before connecting. Signed requests create private Sheets and Drive storage together. Keep both private. Do not edit the history sheet. Decision history shows each member their own records. The manager sees all. The nightly trigger runs in the 2 AM hour in India. Verified decisions leave Firestore after 30 days only when the decision email was submitted. Pending and unsent records remain.
3. Open the private folder from setup. New team files use Drive. Up to six existing Firestore files move per night after size and SHA-256 verification. Move next file runs one transfer manually. Legacy Firebase bucket objects stay in place. Use DailyFlow for access and removal. Replaced and deleted files are queued for Drive trash.

Keep the same project and deployment when updating the script. Preserve the backend mail secret securely. It also signs history and binds storage. Plan a re-signing migration before changing it. If Google is unavailable, check Apps Script Executions and retry after access is restored.

## Account passwords

Members and team leads may keep their current passwords. From Member sign-in, use Forgot password? and enter the registered address. Firebase sends a link to eligible members. Follow the link to choose a password, then return to sign in. Check spam and wait at least one minute before requesting another link. The confirmation intentionally does not identify registered addresses.

Signed-in members and admins can select the key button beside their sidebar profile for their own account. Enter the current password and the new password twice. The form requires at least eight characters. DailyFlow sends these credentials directly to Firebase Authentication. The member recovery form excludes admins, managers, archived and disabled accounts. Existing admin passwords cannot be edited in People.

For maintainers, the backend accepts the deployed Firebase web configuration using a pinned API key fingerprint. When rotating the public web key, configure FIREBASE_WEB_API_KEY on the backend for the same Firebase project or update the fingerprint. Keep Firebase service credentials separate. Firebase controls its own account recovery outside DailyFlow.

## Sign-in reliability

The Vercel site proxies /api/health, /api/auth/login and /api/auth/profile to the Render service. Keep the three destinations in frontend/vercel.json aligned with the backend hostname. Session responses are private and must never be cached. Other endpoints continue using VITE_API_BASE_URL. Local development uses Vite or the configured API URL.

Opening the login page makes one health request. After Firebase sign-in the app retries only read-only session checks for up to about 90 seconds on temporary connection failures, gateway timeouts or startup HTML. A rejected credential or permission error stops immediately. No background keep-alive runs.

## Email replies from team leads

The manager opens Leave & permissions → Team lead email replies. Create a new private standalone Apps Script project in the manager mailbox. Do not edit the existing sender or Workspace add-on. Enable the manifest under Project Settings. Replace appsscript.json and Code.gs using the corresponding copy buttons. Save and run connectReplies within 30 minutes. Review the Gmail read-only permission, which allows reading the entire mailbox. No web deployment is needed. Only the manager grants access. Check reply connection confirms pairing. Verify the checkReplies trigger under Apps Script → Triggers.

From the exact registered lead address, reply to a new request with just APPROVE or REJECT as the first line. Keep the subject intact. Approval is final. The script checks every five minutes, processes plain-text replies with Gmail authentication results, and sends only the sender, decision and signed request reference to DailyFlow. It does not mark mail as read. Unverified, expired, forwarded without reply headers, automated or ambiguous replies can be ignored. If the decision remains pending, use the signed-in DailyFlow review link. For old pending requests or a lead change, the manager can resend to the current approver. This invalidates the earlier code. Codes expire after 14 days. Leads’ own requests continue through the manager panel.

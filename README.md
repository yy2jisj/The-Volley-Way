# The Volley Way

Volleyball club management software built with:

- Next.js 16 + React 19 frontend
- Django 5 backend
- SQLite database for local development

## Prerequisites

- Node.js
- `pnpm`
- Python 3
- Docker Desktop, if you want to run the submitted container setup

## Docker Submission Setup

The project includes a Docker Compose setup for Moodle submission. It starts:

- Django backend on `http://127.0.0.1:8000`
- Next.js frontend on `http://127.0.0.1:3000`
- SQLite data stored in a Docker volume

Run the containerized app:

```bash
docker compose up --build
```

The backend container automatically runs migrations and seeds the demo data on startup. To reset the Docker database,
remove the volume and start again:

```bash
docker compose down -v
docker compose up --build
```

For Gemini-powered assistant intent parsing in Docker, create a local `.env` file in the project root before running
Compose:

```text
GEMINI_API_KEY=your-google-ai-studio-key
GEMINI_MODEL=gemini-2.5-flash
GEMINI_ASSISTANT_ENABLED=true
```

Do not submit a real API key inside the repository. If Moodle needs a single archive, zip the project folder without
`node_modules`, `.next`, `.env`, or `backend/db.sqlite3`; the Docker files rebuild everything.

## Install Dependencies

Frontend:

```bash
pnpm install
```

Backend:

```bash
python3 -m pip install -r backend/requirements.txt
```

## Optional Gemini Assistant Parser

The assistant works without an API key by using deterministic intent parsing and database-backed answers.
To let Gemini classify freer-form questions, create a Google AI Studio key and set it only in the backend terminal:

```bash
export GEMINI_API_KEY="your_google_ai_studio_key"
export GEMINI_MODEL="gemini-2.5-flash"
```

For Windows PowerShell local development, copy the placeholder file and edit the private file:

```powershell
Copy-Item backend\.env.example backend\.env
notepad backend\.env
```

Set the real key in `backend\.env`:

```text
GEMINI_API_KEY=your-real-key
GEMINI_MODEL=gemini-2.5-flash
GEMINI_ASSISTANT_ENABLED=true
```

Django loads `backend/.env` automatically when the backend starts. Restart the backend after adding or changing the
key. The repo ignores real `.env` files; do not put the key in source code, frontend environment variables, tests,
seed data, or committed docs. The backend still queries the local database for the final answer after Gemini returns
only the intent and filters. If `GEMINI_API_KEY` is missing, deterministic parsing is used automatically.

## Database Setup

Run the Django migrations and seed the demo data:

```bash
python3 backend/manage.py migrate
python3 backend/manage.py seed_demo_data
```

If you pull newer changes later, run `python3 backend/manage.py migrate` again before starting the app.
If you want to restore the seeded local demo state, rerun `python3 backend/manage.py seed_demo_data`.

The demo seed includes separate AUB and LAU clubs, men/women/junior varsity teams, matched men and women roster names,
jersey numbers, registrations, emergency contacts, sessions, attendance records, announcements, and sample in-game
stat lines.

## Run The App

Start the backend in one terminal:

```bash
python3 backend/manage.py runserver 127.0.0.1:8000
```

Start the frontend in a second terminal:

```bash
pnpm dev --hostname 127.0.0.1 --port 3000
```

Open:

- Frontend: `http://127.0.0.1:3000`
- Backend API health check: `http://127.0.0.1:8000/api/health/`
- Versioned API health check: `http://127.0.0.1:8000/api/v1/health/`

Use `127.0.0.1` for the frontend during local development so it matches the backend CORS configuration.

Existing frontend calls use `/api/...`. The backend also exposes equivalent `/api/v1/...` routes for backward-compatible
API versioning.

## Demo Accounts

All seeded demo accounts use this password:

```text
password123
```

All seeded emails are safe demo emails. The seed creates two demo clubs so multi-club isolation can be tested.

### AUB Varsity Team

Admins:

- `youssef.admin@aubvarsity.demo`
- `karim.admin@aubvarsity.demo`

Coaches:

- `coach.david@aubvarsity.demo`
- `coach.maya@aubvarsity.demo`
- `coach.rami@aubvarsity.demo`

Example players:

- `player01@aubvarsity.demo`
- `player06@aubvarsity.demo`
- `player11@aubvarsity.demo`

### LAU Varsity Team

Admins:

- `elias.admin@lauvarsity.demo`
- `carl.admin@lauvarsity.demo`

Coaches:

- `coach.carla@lauvarsity.demo`
- `coach.omar@lauvarsity.demo`
- `coach.nadine@lauvarsity.demo`

Example players:

- `player01@lauvarsity.demo`
- `player06@lauvarsity.demo`
- `player11@lauvarsity.demo`

## Development Notes

- The backend uses SQLite for local development.
- Signup creates a new club workspace and its first admin account.
- Admins can create users, create registrations, update registration progress, assign coaches to teams, add registered players to rosters, remove players from rosters, and deactivate/reactivate accounts from the UI.
- Coaches and admins can record attendance on completed sessions from the calendar view.
- Coaches and admins can record player in-game stats from team rosters, including kills, assists, aces, blocks, digs, service errors, attack errors, reception errors, and match notes.
- Team Formation supports coach draft/publish flows, draggable volleyball-court layouts, player-specific notes, player view-only access, and admin view-only access.
- The assistant dashboard can answer scoped questions about schedules, attendance, registrations, coach assignments, announcements, and general help, with Gemini used only for intent parsing when configured.
- The audit log records admin actions such as user, registration, team, and profile-field changes for club admins.
- Signed-in users can change their password from the settings page by providing the current password and a new password.
- Password validation is enforced by Django, so weak passwords such as `password123` are not accepted when creating new accounts from the app UI.

## Useful Checks

Frontend TypeScript:

```bash
pnpm exec tsc --noEmit
```

Backend system check:

```bash
python3 backend/manage.py check
```

Assistant parser smoke test after adding `GEMINI_API_KEY`:

```powershell
$tokenResponse = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/auth/login/ -ContentType "application/json" -Body '{"email":"youssef.admin@aubvarsity.demo","password":"password123"}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/assistant/query/ -Headers @{ Authorization = "Bearer $($tokenResponse.token)" } -ContentType "application/json" -Body '{"question":"Show sessions per coach."}'
```

The response includes `parser.source`. It is `gemini` when Gemini parsing is active, `deterministic` when no key is
configured, and `request` when the frontend sends an explicit assistant mode.

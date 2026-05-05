# Assignment 3 VolleyWay User Story Audit

Audit date: 2026-04-27

Repository: `unc-karim/the-volley-wayy`

Stacks verified:
- Frontend: Next.js 16, React 19, TypeScript, shadcn/Radix UI components.
- Backend: Django 5, SQLite local development database, custom bearer-token auth.

Baseline and verification commands:
- `git pull --ff-only origin main`: already up to date before audit work.
- `python backend/manage.py check`: passed.
- `python backend/manage.py test`: passed after the US9 roster fix, 51 tests.
- `pnpm exec tsc --noEmit`: passed.
- `pnpm lint`: passed.
- `pnpm build`: passed.
- `python backend/manage.py seed_demo_data`: passed, seeded AUB and LAU demo clubs.

Manual/API smoke coverage:
- Logged in through the browser as `player01@aubvarsity.demo`; verified player navigation includes Dashboard, Calendar, Team Formation, Announcements, Assistant, Attendance, Registrations and excludes Teams, User Management, and Audit Log.
- Verified player Calendar page shows assigned session details and RSVP controls without `New Session` or `Create Session`.
- Verified player Announcements page does not show `Create Announcement`.
- Logged in through the browser as `youssef.admin@aubvarsity.demo`; verified admin navigation includes Teams, User Management, Audit Log, and Registrations.
- Verified admin Announcements page shows `Create Announcement`, pin/unpin controls, pinned announcement visibility, and club/coach/team targeted seeded announcements.
- API smoke checks with seeded player, coach, and admin tokens verified dashboard, sessions, announcements, registrations, attendance history, assistant intents, and player create-action denials for sessions, announcements, and teams.

## US0 - Authentication

Status: Complete

Evidence:
- Backend signup, login, logout, password change, token validation, inactive-user invalidation, and auth rate limits are implemented in `backend/api/views.py`.
- `AuthToken` model uses generated 64-character random token keys in `backend/core/models.py`.
- Frontend auth persistence and shared-device logout clearing are implemented in `lib/api.ts` and `hooks/use-user-role.ts`.
- Login and signup UI exist in `app/login/page.tsx` and `app/signup/page.tsx`.
- Sidebar role navigation is filtered in `components/dashboard-sidebar.tsx`.

Testing performed:
- Backend tests include signup, duplicate club rejection, login rate limit, assistant rate limit, role checks, and token-protected routes.
- Browser login/logout smoke verified local auth state clears on logout and redirects to login.

Remaining caveats:
- Tokens are stored in `localStorage`, not an HttpOnly cookie. For this assignment scope, backend token invalidation, logout clearing, inactive-user invalidation, and rate limits are acceptable; production would require stronger browser token storage.

## US1 - Weekly AI-generated summaries

Status: Complete

Evidence:
- Weekly attendance and registration summaries are database-backed in `backend/api/club_insights.py` through `weekly_attendance_summary`, `weekly_registration_summary`, `dashboard_summary`, and scoped query helpers.
- Coach/admin scopes are enforced through `scoped_sessions`, `scoped_registrations`, and team-assignment checks.
- Gemini parsing is optional in `backend/api/assistant_parser.py`; deterministic parsing and answers remain available without credentials.
- Dashboard pages consume `/api/dashboard/summary/` through `components/dashboards/coach-dashboard.tsx` and `components/dashboards/admin-dashboard.tsx`.

Testing performed:
- Backend tests cover coach weekly attendance patterns, admin registration follow-up, dashboard summaries, and cross-club scope.
- API smoke verified `/api/dashboard/summary/` for player, coach, and admin seeded accounts.

Remaining caveats:
- No Gemini key was present locally, so AI parser verification used the deterministic fallback. Backend tests include mocked Gemini parser behavior.

## US2 - Visual dashboards

Status: Complete

Evidence:
- Backend dashboard data comes from `backend/api/club_insights.py`, not hardcoded frontend values.
- Role dashboard components are split across `components/dashboards/player-dashboard.tsx`, `components/dashboards/coach-dashboard.tsx`, and `components/dashboards/admin-dashboard.tsx`.
- Coach dashboard consumes upcoming sessions, attendance trends, pending attendance, registration follow-up, coach workload, and announcements.
- Admin dashboard consumes team comparisons, registration states, attendance trends, session volume, and coach workload.

Testing performed:
- Backend tests cover dashboard summaries, pending attendance, weekly attendance, weekly registration summaries, and cross-club isolation.
- API smoke verified role-specific dashboard payloads for seeded accounts.

Remaining caveats:
- None.

## US3 - Assistant Q&A

Status: Complete

Evidence:
- Intent routing, deterministic parsing, scoped data queries, and natural answers are implemented in `backend/api/club_insights.py`.
- Optional Gemini intent parsing is implemented in `backend/api/assistant_parser.py`, with database-backed final answers.
- Assistant UI is implemented in `app/dashboard/assistant/page.tsx` and the floating assistant in `components/floating-ai-button.tsx`.
- Player, coach, and admin access boundaries are enforced through scoped session, registration, attendance, coach, and announcement helpers.

Testing performed:
- Backend tests cover player upcoming sessions, player specific session details, player attendance history, registration status, coach attendance rates, coach absence thresholds, coach logistics, incomplete registrations, coach assignments, admin registration queries, admin trends, coach role lookup, coach team ownership, sessions per coach, and cross-club leakage prevention.
- API smoke verified player upcoming sessions, coach absence threshold, and admin coach-role queries.

Remaining caveats:
- No live Gemini call was performed because no key was configured. Deterministic fallback is active and tested.

## US4 - Announcements

Status: Complete

Evidence:
- Announcement model supports all members, selected teams, selected coaches, selected players, pinning, priority, and system-created announcements in `backend/core/models.py`.
- Announcement creation, pinning, role restrictions, and club/team scoping are implemented in `backend/api/views.py`.
- Session create/update automatic team announcements are implemented through `create_session_announcement`.
- Visible announcement scoping is implemented in `visible_announcements_for_user` in `backend/api/club_insights.py`.
- UI create/pin controls are implemented in `app/dashboard/announcements/page.tsx` and hidden for players.

Testing performed:
- Backend tests cover visible announcements by role, admin pinning inside own club only, coach broadcasts to assigned team only, session-created announcements, session-updated announcements, and player-specific formation-note announcements.
- Browser smoke verified player has no create button and admin sees create plus pin/unpin controls.
- API smoke verified player POST `/api/announcements/` returns 403.

Remaining caveats:
- None.

## US5 - Emergency contacts

Status: Complete

Evidence:
- Emergency contacts are modeled in `backend/core/models.py`.
- Player profile editing can create, update, or clear emergency contact data in `backend/api/views.py`.
- Coach session response and team roster serializers include emergency contact data for assigned teams only.
- Profile UI is in `app/dashboard/profile/page.tsx`; emergency contact visibility during session responses is in `app/dashboard/calendar/page.tsx`; roster visibility is in `app/dashboard/teams/[id]/page.tsx`.

Testing performed:
- Backend tests cover profile/emergency contact behavior and coach roster/session response access through scoped team APIs.
- Browser smoke verified player profile readiness reports emergency contact data from seeded account.

Remaining caveats:
- Admins manage required profile-field rules and user role/team/profile metadata; direct admin editing of another user's emergency contact is not exposed as a separate admin form.

## US6 - Calendar and session management

Status: Complete

Evidence:
- Backend session listing, creation, updating, conflict checks, automatic RSVP creation, and automatic announcements are implemented in `backend/api/views.py`.
- Role/team scoping uses `user_has_team_access`; players can list assigned sessions and RSVP but cannot create or update sessions.
- Calendar UI is implemented in `app/dashboard/calendar/page.tsx`; `New Session` is rendered only for coaches/admins.

Testing performed:
- Backend tests cover player create denial, coach/admin session creation/update, assigned-team scoping, past-time validation, overlap conflicts, cross-club isolation, automatic announcements, and attendance restrictions.
- Browser smoke verified player calendar shows session date, time, duration, location, description, RSVP controls, and no create button.
- API smoke verified player POST `/api/sessions/` returns 403.

Remaining caveats:
- None.

## US7 - RSVP and attendance

Status: Complete

Evidence:
- RSVP and attendance models are implemented in `backend/core/models.py`.
- Player RSVP endpoint, attendance history endpoint, coach/admin session responses endpoint, and attendance recording endpoint are implemented in `backend/api/views.py`.
- Calendar UI exposes player RSVP, coach/admin RSVP responses, attendance status, and emergency contact details for session response views.
- Attendance history UI is implemented in `app/dashboard/attendance/page.tsx`.

Testing performed:
- Backend tests cover RSVP creation for sessions/team roster changes, RSVP response visibility, attendance recording restrictions, player attendance history, pending attendance submissions, and unrelated-team denial.
- API smoke verified player attendance history and player sessions from seeded data.

Remaining caveats:
- None.

## US8 - Registration status

Status: Complete

Evidence:
- Registration states are modeled as complete, incomplete, and pending in `backend/core/models.py`.
- Player, coach, and admin registration endpoints are implemented in `backend/api/views.py`.
- Registration summary, assistant answers, and dashboard summaries share the same `Registration` records in `backend/api/club_insights.py`.
- Registration UI is implemented in `app/dashboard/registrations/page.tsx`.

Testing performed:
- Backend tests cover player registration status, coach assigned-team registrations, admin club-wide registrations, admin create/update validation, assistant registration answers, and dashboard summaries.
- API smoke verified player `/registrations/me/`, coach `/registrations/coach/`, and admin `/admin/registrations/` against seeded data.

Remaining caveats:
- None.

## US9 - Team and role management

Status: Fixed

Evidence:
- Admin team creation, roster add/remove, user creation, role updates, coach team assignments, and active/inactive user handling are implemented in `backend/api/views.py`.
- Team/assignment/registration data models are in `backend/core/models.py`.
- Teams UI and team detail roster management are implemented in `app/dashboard/teams/page.tsx`, `app/dashboard/teams/[id]/page.tsx`, and `app/dashboard/users/page.tsx`.
- Player navigation excludes Teams, and backend admin endpoints reject player access.

Fix implemented:
- `backend/api/views.py`: replaced Unix-only `strftime("%-d")` in `serialize_stat_session` with a portable local date label. On Windows, the old format caused `GET /api/teams/<id>/` to return 500 when match/friendly stat sessions were present, breaking roster/team-management visibility.

Testing performed:
- Targeted backend tests passed: `test_team_roster_includes_player_attendance_stats` and `test_coach_can_record_player_game_stats_for_team_matches`.
- Full backend suite passed after fix: 51 tests.
- API smoke verified player POST `/api/admin/teams/` returns 403.
- Browser smoke verified player navigation excludes Teams and admin Teams page exposes team management after load.

Remaining caveats:
- None.

## US10 - Profile/contact editing

Status: Complete

Evidence:
- Self-service profile editing for players, coaches, and admins is implemented in `profile_view` in `backend/api/views.py`.
- Required profile-field configuration is modeled in `ProfileFieldRequirement` and administered through `admin_profile_fields_view`.
- Frontend profile and settings UI are implemented in `app/dashboard/profile/page.tsx`, `app/dashboard/settings/page.tsx`, and `app/dashboard/settings/profile-fields/page.tsx`.
- Updated user/contact data is read through `/api/auth/me/`, `/api/profile/me/`, roster serializers, and dashboard/profile readiness components.

Testing performed:
- Backend tests cover profile updates, player position/jersey validation, emergency contact behavior, admin profile-field rules, and admin user detail updates.
- Browser smoke verified player dashboard profile readiness uses seeded contact/emergency data.

Remaining caveats:
- Admin required profile-field configuration exists; direct admin editing of another user's phone/emergency contact is limited to available admin user/profile workflows rather than a dedicated emergency-contact editor.

## Summary

All US0-US10 stories are implemented with backend protection and UI exposure. One bug was found and fixed for US9/team roster visibility on Windows. No remaining assignment-blocking issues were found.

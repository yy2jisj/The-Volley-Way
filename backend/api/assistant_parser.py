import json
import os
import re
import sys
from dataclasses import dataclass

from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from core.models import Team, TeamAssignment, User


SUPPORTED_ASSISTANT_INTENTS = {
    'general_help',
    'upcoming_sessions',
    'session_logistics',
    'absence_threshold',
    'club_sessions',
    'attendance_history',
    'attendance_trends',
    'coach_lookup',
    'coach_assignments',
    'registration_followup',
    'player_registration_status',
    'announcement_lookup',
    'formation_status',
    'create_session',
    'create_announcement',
}

SUPPORTED_FILTER_KEYS = {
    'team_id',
    'coach_id',
    'session_id',
    'location',
    'threshold',
    'start',
    'end',
}


@dataclass
class AssistantParseResult:
    intent: str | None = None
    filters: dict | None = None
    source: str = 'deterministic'
    model: str | None = None
    warning: str | None = None


def parse_with_gemini(user, question):
    api_key = os.environ.get('GEMINI_API_KEY') or os.environ.get('GOOGLE_API_KEY')
    if not api_key or _running_tests() or _gemini_disabled():
        return AssistantParseResult()

    model = os.environ.get('GEMINI_MODEL', 'gemini-2.5-flash')
    prompt = _build_parser_prompt(user, question)

    try:
        payload = _generate_gemini_json(api_key, model, prompt)
    except ImportError:
        return AssistantParseResult(
            model=model,
            warning='Gemini parser is configured but google-genai is not installed.',
        )
    except Exception:
        return AssistantParseResult(
            model=model,
            warning='Gemini parser was unavailable, so the deterministic parser was used.',
        )

    intent = payload.get('intent') if isinstance(payload, dict) else None
    if intent not in SUPPORTED_ASSISTANT_INTENTS:
        return AssistantParseResult(
            model=model,
            warning='Gemini returned an unsupported intent, so the deterministic parser was used.',
        )

    filters = _sanitize_filters(payload.get('filters'), user)
    return AssistantParseResult(
        intent=intent,
        filters=filters,
        source='gemini',
        model=model,
    )


def merge_assistant_filters(parsed_filters, request_filters):
    merged = {}
    if isinstance(parsed_filters, dict):
        merged.update(parsed_filters)

    if isinstance(request_filters, dict):
        for key, value in request_filters.items():
            if key in SUPPORTED_FILTER_KEYS and _has_filter_value(value):
                merged[key] = value

    return merged


def _running_tests():
    return any(argument == 'test' or argument.endswith('/test') for argument in sys.argv)


def _gemini_disabled():
    value = os.environ.get('GEMINI_ASSISTANT_ENABLED', '').strip().lower()
    return value in {'0', 'false', 'no', 'off'}


def _build_parser_prompt(user, question):
    teams = _team_context(user)
    coaches = _coach_context(user)
    now = timezone.now().isoformat()

    return f"""
You are an intent parser for The Volley Way assistant.
Return only valid JSON. Do not answer the user.

Allowed intents:
- general_help: greetings, thanks, help requests, or questions that are not asking for club records.
- upcoming_sessions: a user's upcoming practices, matches, or sessions.
- session_logistics: time, location, duration, opponent, or details for a specific session or match.
- absence_threshold: players with at least a threshold number of absences.
- club_sessions: admin-wide schedule questions across the club.
- attendance_history: a player's own recorded attendance history.
- attendance_trends: attendance rates, trends, or engagement patterns.
- coach_lookup: coach list, coach assignments, or coach workload.
- coach_assignments: assigned team questions for a coach, including "my teams" for coaches or "which teams does Coach X handle" for admins.
- registration_followup: incomplete or pending registration/document follow-up for assigned teams or club-admin scope.
- player_registration_status: a player's own registration or paperwork status.
- announcement_lookup: recent announcements, notifications, direct player notes, or messages visible to the user.
- formation_status: team formation, lineup, rotation, player positions, or player-specific formation notes.
- create_session: requests to book, schedule, add, or create a calendar session, practice, match, or friendly.
- create_announcement: requests to draft, make, send, publish, or create an announcement.

Output shape:
{{
  "intent": "one allowed intent",
  "filters": {{
    "team_id": integer or null,
    "coach_id": integer or null,
    "session_id": integer or null,
    "location": string or null,
    "threshold": integer or null,
    "start": ISO-8601 date/datetime string or null,
    "end": ISO-8601 date/datetime string or null
  }}
}}

Rules:
- Use IDs only from the provided team and coach context.
- Use general_help for greetings like "hello", "hi", or "thanks", and for unsupported questions outside club records.
- If the user asks about "next week", leave start and end null because the backend applies the next-seven-days window.
- If the user asks about attendance trends without dates, leave start and end null because the backend applies the last-30-days window.
- For this week, last week, this month, last month, or past 30 days, return matching start/end dates when you can infer them safely.
- If a filter is unknown or not directly present in the question, use null.
- Prefer session_logistics when the user asks where, when, opponent, details, or match logistics.
- Prefer absence_threshold when the user asks about absences, missed sessions, or follow-up thresholds.
- Prefer attendance_history when a player asks for their own attendance history, attendance records, absences, or attended sessions.
- Prefer coach_lookup only for coach/staffing questions.
- Prefer coach_assignments when the user asks which teams a coach handles or which teams they are assigned to.
- Prefer registration_followup when the user asks about pending, incomplete, missing, or follow-up registration documents.
- Prefer player_registration_status when a player asks about their own registration, paperwork, or documents.
- Prefer announcement_lookup when the user asks what announcements, notifications, messages, or alerts they have.
- Prefer formation_status when the user asks about team formation, lineup, rotation, player positions, or notes in the formation.
- Prefer create_session when the user asks to book, schedule, add, or create a calendar item.
- Prefer create_announcement when the user asks to make, publish, send, notify, tell, or announce something.

Current time: {now}
User role: {user.role}
Accessible teams: {json.dumps(teams)}
Visible coaches: {json.dumps(coaches)}
Question: {question}
""".strip()


def _team_context(user):
    teams = Team.objects.filter(club=user.club)
    if user.role == User.Role.COACH:
        teams = teams.filter(
            assignments__user=user,
            assignments__role=TeamAssignment.AssignmentRole.COACH,
            assignments__active=True,
        )
    elif user.role == User.Role.PLAYER:
        teams = teams.filter(
            assignments__user=user,
            assignments__role=TeamAssignment.AssignmentRole.PLAYER,
            assignments__active=True,
        )

    return [
        {
            'id': team.id,
            'name': team.name,
            'age_group': team.age_group,
            'display_name': f'{team.name} ({team.age_group})' if team.age_group else team.name,
        }
        for team in teams.distinct().order_by('name', 'age_group')
    ]


def _coach_context(user):
    if user.role == User.Role.ADMIN:
        coaches = User.objects.filter(club=user.club, role=User.Role.COACH, is_active=True)
    elif user.role == User.Role.COACH:
        coaches = User.objects.filter(pk=user.pk)
    else:
        coaches = User.objects.none()

    return [
        {
            'id': coach.id,
            'name': coach.get_full_name() or coach.username,
            'email': coach.email,
        }
        for coach in coaches.order_by('first_name', 'last_name', 'username')
    ]


def _generate_gemini_json(api_key, model, prompt):
    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise ImportError('google-genai is not installed') from exc

    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=model,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type='application/json',
            temperature=0,
        ),
    )
    return json.loads(_extract_json(response.text or ''))


def _extract_json(value):
    text = value.strip()
    if text.startswith('```'):
        text = re.sub(r'^```(?:json)?\s*', '', text)
        text = re.sub(r'\s*```$', '', text)

    match = re.search(r'\{.*\}', text, flags=re.DOTALL)
    if match:
        return match.group(0)
    return text


def _sanitize_filters(filters, user):
    if not isinstance(filters, dict):
        return {}

    team_ids = {team['id'] for team in _team_context(user)}
    coach_ids = {coach['id'] for coach in _coach_context(user)}
    sanitized = {}

    team_id = _positive_int(filters.get('team_id'))
    if team_id and team_id in team_ids:
        sanitized['team_id'] = team_id

    coach_id = _positive_int(filters.get('coach_id'))
    if coach_id and coach_id in coach_ids:
        sanitized['coach_id'] = coach_id

    session_id = _positive_int(filters.get('session_id'))
    if session_id:
        sanitized['session_id'] = session_id

    threshold = _positive_int(filters.get('threshold'))
    if threshold:
        sanitized['threshold'] = min(threshold, 100)

    location = filters.get('location')
    if isinstance(location, str) and location.strip():
        sanitized['location'] = location.strip()[:120]

    start = _valid_datetime_filter(filters.get('start'))
    if start:
        sanitized['start'] = start

    end = _valid_datetime_filter(filters.get('end'))
    if end:
        sanitized['end'] = end

    return sanitized


def _positive_int(value):
    if value is None or value == '':
        return None
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return None
    return parsed if parsed > 0 else None


def _valid_datetime_filter(value):
    if not isinstance(value, str) or not value.strip():
        return None

    cleaned = value.strip()[:40]
    if parse_datetime(cleaned) or parse_date(cleaned):
        return cleaned
    return None


def _has_filter_value(value):
    return value is not None and value != '' and value != 'all'

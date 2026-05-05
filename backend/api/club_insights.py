import re
from collections import defaultdict
from datetime import datetime, time, timedelta

from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from core.models import (
    Announcement,
    AttendanceRecord,
    Registration,
    Session,
    Team,
    TeamAssignment,
    TeamFormation,
    User,
)
from .assistant_parser import (
    SUPPORTED_ASSISTANT_INTENTS,
    merge_assistant_filters,
    parse_with_gemini,
)


DEFAULT_ABSENCE_THRESHOLD = 2
LOW_ATTENDANCE_RATE = 0.8


def get_team_display_name(team):
    return f'{team.name} ({team.age_group})' if team.age_group else team.name


def resolve_intent(question, explicit_intent=None, user=None):
    if explicit_intent in SUPPORTED_ASSISTANT_INTENTS:
        return explicit_intent

    normalized = (question or '').lower()
    if is_general_assistant_question(question):
        return 'general_help'

    if user and user.role in [User.Role.COACH, User.Role.ADMIN] and any(
        token in normalized
        for token in ['book', 'schedule a', 'schedule an', 'add a session', 'add practice', 'create session', 'create practice', 'create match', 'put on the calendar']
    ):
        return 'create_session'
    if user and user.role in [User.Role.COACH, User.Role.ADMIN] and any(
        token in normalized
        for token in ['announce', 'announcement', 'notify', 'tell the team', 'tell players', 'send message', 'send an update']
    ):
        return 'create_announcement'

    if any(token in normalized for token in ['formation', 'lineup', 'line up', 'rotation', 'starting six', 'player note', 'my note']):
        return 'formation_status'
    if any(token in normalized for token in ['announcement', 'announcements', 'notification', 'notifications', 'message', 'messages', 'alert', 'alerts']):
        return 'announcement_lookup'

    if any(token in normalized for token in ['registration', 'registrations', 'document', 'documents', 'follow up', 'follow-up']):
        if user and user.role == User.Role.PLAYER and any(token in normalized for token in ['my', 'own', 'me', 'status']):
            return 'player_registration_status'
        return 'registration_followup'
    if (
        user
        and user.role == User.Role.PLAYER
        and any(token in normalized for token in ['attendance', 'absence', 'absences', 'absent', 'missed'])
        and any(token in normalized for token in ['my', 'history', 'record', 'records', 'absences', 'attended', 'missed'])
    ):
        return 'attendance_history'
    if (
        user
        and user.role == User.Role.COACH
        and any(token in normalized for token in ['my teams', 'assigned teams', 'teams am i assigned', 'teams do i coach'])
    ):
        return 'coach_assignments'
    if (
        user
        and user.role == User.Role.ADMIN
        and 'coach' in normalized
        and any(token in normalized for token in ['team', 'teams', 'responsible', 'handle', 'assigned'])
    ):
        return 'coach_assignments'
    if any(token in normalized for token in ['absence', 'absent', 'missed']):
        return 'absence_threshold'
    if any(token in normalized for token in ['attendance trend', 'attendance rate', 'attendance rates', 'lowest attendance', 'attendance dropped', 'trends']):
        return 'attendance_trends'
    if user and user.role == User.Role.ADMIN and any(
        token in normalized for token in ['which users are coaches', 'show all coaches', 'coach role', 'coach accounts', 'list coaches']
    ):
        return 'coach_lookup'
    if 'coach' in normalized or 'coaches' in normalized:
        return 'coach_lookup' if user and user.role == User.Role.ADMIN else 'upcoming_sessions'
    if any(token in normalized for token in ['logistics', 'opponent', 'where', 'location', 'match', 'what time', 'duration', 'details', 'expect', 'tomorrow']):
        return 'session_logistics'
    if user and user.role == User.Role.ADMIN and any(token in normalized for token in ['sessions by team', 'most sessions', 'scheduling imbalance', 'schedule imbalance']):
        return 'club_sessions'
    if any(token in normalized for token in ['club', 'across']):
        return 'club_sessions'
    if any(
        token in normalized
        for token in [
            'upcoming',
            'schedule',
            'scheduled',
            'session',
            'sessions',
            'practice',
            'practices',
            'training',
            'trainings',
            'game',
            'games',
            'next week',
            'this week',
            'today',
            'tonight',
        ]
    ):
        return 'upcoming_sessions'
    return 'general_help'


def is_general_assistant_question(question):
    normalized = re.sub(r'[^a-z0-9\s]', ' ', question or '', flags=re.IGNORECASE).lower()
    normalized = ' '.join(normalized.split())
    if not normalized:
        return True

    direct_messages = {
        'hello',
        'hi',
        'hey',
        'yo',
        'good morning',
        'good afternoon',
        'good evening',
        'thanks',
        'thank you',
        'thank you assistant',
        'help',
        'what can you do',
        'what can i ask',
        'what can i ask you',
        'how can you help',
    }
    return normalized in direct_messages


def parse_assistant_threshold(question, filters):
    if isinstance(filters.get('threshold'), int):
        return max(1, filters['threshold'])

    try:
        return max(1, int(filters.get('threshold')))
    except (TypeError, ValueError):
        pass

    match = re.search(r'(\d+)\s+(?:absence|absences|missed)', question or '', flags=re.IGNORECASE)
    if match:
        return max(1, int(match.group(1)))

    return DEFAULT_ABSENCE_THRESHOLD


def parse_optional_datetime(value, fallback=None, *, end_of_day=False):
    if not value:
        return fallback

    parsed = parse_datetime(str(value))
    if parsed is None:
        parsed_date = parse_date(str(value))
        if parsed_date:
            parsed = datetime.combine(
                parsed_date,
                time.max if end_of_day else time.min,
            )

    if parsed is None:
        return fallback

    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, timezone.get_current_timezone())
    return parsed


def next_week_window(filters=None):
    filters = filters or {}
    now = timezone.now()
    start = parse_optional_datetime(filters.get('start'), now)
    end = parse_optional_datetime(filters.get('end'), start + timedelta(days=7), end_of_day=True)
    return start, end


def trend_window(filters=None):
    filters = filters or {}
    now = timezone.now()
    start = parse_optional_datetime(filters.get('start'), now - timedelta(days=30))
    end = parse_optional_datetime(filters.get('end'), now, end_of_day=True)
    return start, end


def month_window(offset=0):
    now = timezone.localtime()
    month_index = (now.month - 1) + offset
    year = now.year + (month_index // 12)
    month = (month_index % 12) + 1
    start = timezone.make_aware(datetime.combine(datetime(year, month, 1).date(), time.min), timezone.get_current_timezone())
    next_month_index = month_index + 1
    next_year = now.year + (next_month_index // 12)
    next_month = (next_month_index % 12) + 1
    end = timezone.make_aware(datetime.combine(datetime(next_year, next_month, 1).date(), time.min), timezone.get_current_timezone())
    return start, end


def week_window(offset=0):
    now = timezone.localtime()
    start_date = now.date() - timedelta(days=now.weekday()) + timedelta(days=offset * 7)
    start = timezone.make_aware(datetime.combine(start_date, time.min), timezone.get_current_timezone())
    return start, start + timedelta(days=7)


def apply_question_context_filters(user, question, filters=None, intent=None):
    filters = dict(filters or {})
    normalized = (question or '').lower()

    if not filters.get('team_id'):
        for team in Team.objects.filter(id__in=scoped_team_ids(user)).order_by('name', 'age_group'):
            names = {team.name.lower()}
            if team.age_group:
                names.add(f'{team.name} {team.age_group}'.lower())
                names.add(f'{team.name} ({team.age_group})'.lower())
            if any(name and name in normalized for name in names):
                filters['team_id'] = team.id
                break

    if filters.get('start') or filters.get('end'):
        return filters

    start = end = None
    if 'past 30 days' in normalized or 'last 30 days' in normalized:
        end = timezone.now()
        start = end - timedelta(days=30)
    elif 'last week' in normalized:
        start, end = week_window(-1)
    elif 'this week' in normalized or 'current week' in normalized:
        start, end = week_window(0)
        if intent == 'attendance_trends':
            end = min(end, timezone.now())
    elif 'last month' in normalized:
        start, end = month_window(-1)
    elif 'this month' in normalized or 'current month' in normalized:
        start, end = month_window(0)
        if intent == 'attendance_trends':
            end = min(end, timezone.now())
    elif 'tomorrow' in normalized:
        tomorrow = timezone.localtime().date() + timedelta(days=1)
        start = timezone.make_aware(datetime.combine(tomorrow, time.min), timezone.get_current_timezone())
        end = timezone.make_aware(datetime.combine(tomorrow, time.max), timezone.get_current_timezone())

    if start:
        filters['start'] = start.isoformat()
    if end:
        filters['end'] = end.isoformat()
    return filters


def serialize_team_basic(team):
    display_name = f'{team.name} ({team.age_group})' if team.age_group else team.name
    return {
        'id': team.id,
        'name': team.name,
        'age_group': team.age_group,
        'display_name': display_name,
    }


def user_team_ids(user, assignment_role=None):
    assignments = TeamAssignment.objects.filter(user=user, active=True, team__club=user.club)
    if assignment_role:
        assignments = assignments.filter(role=assignment_role)
    return list(assignments.values_list('team_id', flat=True))


def scoped_team_ids(user):
    if user.role == User.Role.ADMIN:
        return list(Team.objects.filter(club=user.club).values_list('id', flat=True))
    if user.role == User.Role.COACH:
        return user_team_ids(user, TeamAssignment.AssignmentRole.COACH)
    return user_team_ids(user, TeamAssignment.AssignmentRole.PLAYER)


def scoped_sessions(user):
    sessions = Session.objects.select_related('team', 'created_by').filter(team__club=user.club)
    if user.role == User.Role.ADMIN:
        return sessions
    if user.role == User.Role.COACH:
        return sessions.filter(
            team__assignments__user=user,
            team__assignments__role=TeamAssignment.AssignmentRole.COACH,
            team__assignments__active=True,
        )
    return sessions.filter(
        team__assignments__user=user,
        team__assignments__role=TeamAssignment.AssignmentRole.PLAYER,
        team__assignments__active=True,
    )


def apply_session_filters(sessions, filters):
    filters = filters or {}
    team_id = filters.get('team_id')
    coach_id = filters.get('coach_id')
    location = (filters.get('location') or '').strip()
    session_id = filters.get('session_id')

    if team_id:
        sessions = sessions.filter(team_id=team_id)
    if coach_id:
        sessions = sessions.filter(
            team__assignments__user_id=coach_id,
            team__assignments__role=TeamAssignment.AssignmentRole.COACH,
            team__assignments__active=True,
        )
    if location:
        sessions = sessions.filter(location__icontains=location)
    if session_id:
        sessions = sessions.filter(pk=session_id)

    return sessions.distinct()


def response_summary_for_session(session):
    rsvps = list(session.rsvps.all())
    return {
        'yes': sum(1 for rsvp in rsvps if rsvp.status == 'yes'),
        'late': sum(1 for rsvp in rsvps if rsvp.status == 'late'),
        'no': sum(1 for rsvp in rsvps if rsvp.status == 'no'),
        'pending': sum(1 for rsvp in rsvps if rsvp.status == 'pending'),
    }


def serialize_session_brief(session):
    return {
        'id': session.id,
        'title': session.title,
        'team': serialize_team_basic(session.team),
        'session_type': session.session_type,
        'scheduled_at': session.scheduled_at.isoformat(),
        'duration_minutes': session.duration_minutes,
        'location': session.location,
        'opponent': session.opponent,
        'description': session.description,
        'response_summary': response_summary_for_session(session),
    }


def upcoming_sessions(user, filters=None, *, limit=20):
    start, end = next_week_window(filters)
    sessions = apply_session_filters(scoped_sessions(user), filters)
    sessions = (
        sessions.filter(scheduled_at__gte=start, scheduled_at__lte=end)
        .prefetch_related('rsvps')
        .order_by('scheduled_at')
    )
    if limit:
        sessions = sessions[:limit]
    return [serialize_session_brief(session) for session in sessions], start, end


def session_logistics(user, filters=None, question='', *, limit=5):
    filters = apply_question_context_filters(user, question, filters, 'session_logistics')
    sessions = apply_session_filters(scoped_sessions(user), filters)
    sessions = sessions.filter(scheduled_at__gte=timezone.now()).prefetch_related('rsvps')

    normalized = (question or '').lower()
    if 'match' in normalized:
        sessions = sessions.filter(session_type=Session.SessionType.MATCH)

    words = [
        token
        for token in re.findall(r'[a-zA-Z0-9]+', normalized)
        if len(token) >= 4 and token not in {'session', 'sessions', 'logistics', 'where', 'when', 'what'}
    ]
    title_query = Q()
    for word in words[:4]:
        title_query |= Q(title__icontains=word) | Q(opponent__icontains=word) | Q(location__icontains=word)
    if title_query:
        matching = sessions.filter(title_query)
        if matching.exists():
            sessions = matching

    return [serialize_session_brief(session) for session in sessions.order_by('scheduled_at')[:limit]]


def pending_attendance_submissions(user, filters=None):
    if user.role == User.Role.PLAYER:
        return []

    end = parse_optional_datetime((filters or {}).get('end'), timezone.now(), end_of_day=True)
    end = min(end, timezone.now())
    start = parse_optional_datetime((filters or {}).get('start'), None)
    sessions = apply_session_filters(scoped_sessions(user), filters).filter(scheduled_at__lt=end)
    if start:
        sessions = sessions.filter(scheduled_at__gte=start)

    sessions = sessions.prefetch_related('attendance_records').order_by('-scheduled_at')
    pending = []
    for session in sessions:
        roster_count = TeamAssignment.objects.filter(
            team=session.team,
            role=TeamAssignment.AssignmentRole.PLAYER,
            active=True,
        ).count()
        recorded_count = session.attendance_records.count()
        missing_count = max(0, roster_count - recorded_count)
        if missing_count:
            pending.append(
                {
                    **serialize_session_brief(session),
                    'roster_count': roster_count,
                    'recorded_count': recorded_count,
                    'missing_count': missing_count,
                }
            )
    return pending


def attendance_trends(user, filters=None):
    start, end = trend_window(filters)
    sessions = apply_session_filters(scoped_sessions(user), filters).filter(
        scheduled_at__gte=start,
        scheduled_at__lte=end,
    )
    records = AttendanceRecord.objects.select_related('session', 'session__team', 'player').filter(
        session__in=sessions,
        session__team__club=user.club,
    )
    previous_start = start - (end - start)
    previous_end = start
    previous_sessions = apply_session_filters(scoped_sessions(user), filters).filter(
        scheduled_at__gte=previous_start,
        scheduled_at__lt=previous_end,
    )
    previous_records = AttendanceRecord.objects.select_related('session', 'session__team', 'player').filter(
        session__in=previous_sessions,
        session__team__club=user.club,
    )

    attended = 0
    absent = 0
    late = 0
    total = 0
    by_team = defaultdict(lambda: {'attended': 0, 'late': 0, 'absent': 0, 'total': 0, 'team': None})
    previous_attended = 0
    previous_total = 0
    previous_by_team = defaultdict(lambda: {'attended': 0, 'total': 0})

    for record in records:
        total += 1
        team_bucket = by_team[record.session.team_id]
        team_bucket['team'] = serialize_team_basic(record.session.team)
        team_bucket['total'] += 1

        if record.status in [AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.LATE]:
            attended += 1
            team_bucket['attended'] += 1
        if record.status == AttendanceRecord.Status.LATE:
            late += 1
            team_bucket['late'] += 1
        if record.status == AttendanceRecord.Status.ABSENT:
            absent += 1
            team_bucket['absent'] += 1

    for record in previous_records:
        previous_total += 1
        previous_bucket = previous_by_team[record.session.team_id]
        previous_bucket['total'] += 1
        if record.status in [AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.LATE]:
            previous_attended += 1
            previous_bucket['attended'] += 1

    per_team = []
    for bucket in by_team.values():
        team_id = bucket['team']['id']
        previous_bucket = previous_by_team.get(team_id, {'attended': 0, 'total': 0})
        previous_rate = (
            previous_bucket['attended'] / previous_bucket['total']
            if previous_bucket['total']
            else None
        )
        attendance_rate = bucket['attended'] / bucket['total'] if bucket['total'] else None
        per_team.append(
            {
                'team': bucket['team'],
                'attendance_rate': attendance_rate,
                'previous_attendance_rate': previous_rate,
                'attendance_rate_delta': attendance_rate - previous_rate
                if attendance_rate is not None and previous_rate is not None
                else None,
                'attended': bucket['attended'],
                'late': bucket['late'],
                'absent': bucket['absent'],
                'total': bucket['total'],
            }
        )

    per_team.sort(key=lambda item: item['team']['display_name'])
    attendance_rate = attended / total if total else None
    previous_attendance_rate = previous_attended / previous_total if previous_total else None
    return {
        'start': start.isoformat(),
        'end': end.isoformat(),
        'previous_start': previous_start.isoformat(),
        'previous_end': previous_end.isoformat(),
        'attendance_rate': attendance_rate,
        'previous_attendance_rate': previous_attendance_rate,
        'attendance_rate_delta': attendance_rate - previous_attendance_rate
        if attendance_rate is not None and previous_attendance_rate is not None
        else None,
        'attended': attended,
        'late': late,
        'absent': absent,
        'total': total,
        'per_team': per_team,
    }


def players_at_absence_threshold(user, filters=None, *, threshold=DEFAULT_ABSENCE_THRESHOLD):
    if user.role == User.Role.PLAYER:
        return []

    start, end = trend_window(filters)
    sessions = apply_session_filters(scoped_sessions(user), filters).filter(
        scheduled_at__gte=start,
        scheduled_at__lte=end,
    )
    records = AttendanceRecord.objects.select_related('player', 'session', 'session__team').filter(
        session__in=sessions,
        session__team__club=user.club,
        status=AttendanceRecord.Status.ABSENT,
    )

    players = {}
    for record in records:
        bucket = players.setdefault(
            record.player_id,
            {
                'player': {
                    'id': record.player_id,
                    'name': record.player.get_full_name() or record.player.username,
                    'email': record.player.email,
                },
                'absence_count': 0,
                'teams': {},
            },
        )
        bucket['absence_count'] += 1
        bucket['teams'][record.session.team_id] = serialize_team_basic(record.session.team)

    results = []
    for bucket in players.values():
        if bucket['absence_count'] >= threshold:
            results.append(
                {
                    'player': bucket['player'],
                    'absence_count': bucket['absence_count'],
                    'teams': list(bucket['teams'].values()),
                }
            )

    return sorted(results, key=lambda item: (-item['absence_count'], item['player']['name']))


def coach_queryset_for_user(user, filters=None, question=''):
    filters = filters or {}
    start, end = next_week_window(filters)
    if user.role != User.Role.ADMIN:
        coaches = User.objects.filter(pk=user.pk)
    else:
        coaches = User.objects.filter(club=user.club, role=User.Role.COACH, is_active=True)
        coach_id = filters.get('coach_id')
        if coach_id:
            coaches = coaches.filter(pk=coach_id)

        normalized = (question or '').lower()
        if normalized and not coach_id:
            matched_ids = []
            for coach in coaches:
                name = (coach.get_full_name() or coach.username).lower()
                email = coach.email.lower()
                tokens = [token for token in re.findall(r'[a-z0-9]+', normalized) if len(token) >= 3]
                if any(token in name or token in email for token in tokens):
                    matched_ids.append(coach.id)
            if matched_ids:
                coaches = coaches.filter(pk__in=matched_ids)

    return coaches, start, end


def coach_workload(user, filters=None, question=''):
    coaches, start, end = coach_queryset_for_user(user, filters, question)
    results = []
    for coach in coaches.order_by('first_name', 'last_name', 'username'):
        team_ids = user_team_ids(coach, TeamAssignment.AssignmentRole.COACH)
        sessions = Session.objects.filter(
            team__club=user.club,
            team_id__in=team_ids,
            scheduled_at__gte=start,
            scheduled_at__lte=end,
        )
        results.append(
            {
                'coach': {
                    'id': coach.id,
                    'name': coach.get_full_name() or coach.username,
                    'email': coach.email,
                },
                'team_count': len(team_ids),
                'session_count': sessions.count(),
                'teams': [
                    serialize_team_basic(team)
                    for team in Team.objects.filter(club=user.club, id__in=team_ids)
                ],
            }
        )
    normalized = (question or '').lower()
    if any(token in normalized for token in ['most', 'highest', 'busiest', 'top']):
        ranked = sorted(results, key=lambda item: (-item['session_count'], item['coach']['name']))
        if not ranked:
            return []
        top_count = ranked[0]['session_count']
        return [item for item in ranked if item['session_count'] == top_count]
    return results


def coach_assignments(user, filters=None, question=''):
    coaches, _start, _end = coach_queryset_for_user(user, filters, question)
    results = []
    for coach in coaches.order_by('first_name', 'last_name', 'username'):
        team_ids = user_team_ids(coach, TeamAssignment.AssignmentRole.COACH)
        teams = Team.objects.filter(club=user.club, id__in=team_ids).order_by('name', 'age_group')
        results.append(
            {
                'coach': {
                    'id': coach.id,
                    'name': coach.get_full_name() or coach.username,
                    'email': coach.email,
                },
                'team_count': teams.count(),
                'teams': [serialize_team_basic(team) for team in teams],
            }
        )
    return results


def registration_followup(user, filters=None, question=''):
    if user.role == User.Role.PLAYER:
        return []

    filters = filters or {}
    normalized = (question or '').lower()
    if 'pending' in normalized and 'incomplete' not in normalized:
        statuses = [Registration.Status.PENDING]
    elif 'incomplete' in normalized and 'pending' not in normalized:
        statuses = [Registration.Status.INCOMPLETE]
    elif 'complete' in normalized and 'incomplete' not in normalized:
        statuses = [Registration.Status.COMPLETE]
    elif 'status' in normalized:
        statuses = [Registration.Status.COMPLETE, Registration.Status.INCOMPLETE, Registration.Status.PENDING]
    else:
        statuses = [Registration.Status.INCOMPLETE, Registration.Status.PENDING]

    registrations = Registration.objects.select_related('player', 'team').filter(
        team__club=user.club,
        player__club=user.club,
        status__in=statuses,
    )

    if user.role == User.Role.COACH:
        registrations = registrations.filter(
            team_id__in=user_team_ids(user, TeamAssignment.AssignmentRole.COACH)
        )
    if filters.get('team_id'):
        registrations = registrations.filter(team_id=filters['team_id'])

    player_tokens = [
        token
        for token in re.findall(r'[a-z0-9]+', normalized)
        if len(token) >= 3
        and token
        not in {
            'registration',
            'registrations',
            'status',
            'pending',
            'incomplete',
            'complete',
            'documents',
            'document',
            'players',
            'player',
            'show',
            'what',
            'which',
            'need',
            'follow',
            'before',
            'team',
            'teams',
        }
    ]
    if player_tokens:
        matched_ids = []
        for registration in registrations:
            searchable = f'{registration.player.get_full_name()} {registration.player.email}'.lower()
            if any(token in searchable for token in player_tokens):
                matched_ids.append(registration.player_id)
        if matched_ids:
            registrations = registrations.filter(player_id__in=matched_ids)

    return [
        {
            'player': {
                'id': registration.player_id,
                'name': registration.player.get_full_name() or registration.player.username,
                'email': registration.player.email,
            },
            'team': serialize_team_basic(registration.team),
            'status': registration.status,
            'completed_documents': registration.completed_documents,
            'total_documents': registration.total_documents,
            'notes': registration.notes,
            'updated_at': registration.updated_at.isoformat(),
        }
        for registration in registrations.order_by('team__name', 'player__first_name', 'player__last_name')
    ]


def player_registration_status(user, filters=None):
    if user.role != User.Role.PLAYER:
        return []

    filters = filters or {}
    registrations = Registration.objects.select_related('player', 'team').filter(
        player=user,
        player__club=user.club,
        team__club=user.club,
    )
    if filters.get('team_id'):
        registrations = registrations.filter(team_id=filters['team_id'])

    return [
        {
            'player': {
                'id': registration.player_id,
                'name': registration.player.get_full_name() or registration.player.username,
                'email': registration.player.email,
            },
            'team': serialize_team_basic(registration.team),
            'status': registration.status,
            'completed_documents': registration.completed_documents,
            'total_documents': registration.total_documents,
            'notes': registration.notes,
            'updated_at': registration.updated_at.isoformat(),
        }
        for registration in registrations.order_by('team__name', 'team__age_group')
    ]


def player_attendance_history(user, filters=None, *, limit=20):
    if user.role != User.Role.PLAYER:
        return []

    filters = filters or {}
    records = AttendanceRecord.objects.select_related('session', 'session__team').filter(
        player=user,
        session__team__club=user.club,
    )
    if filters.get('team_id'):
        records = records.filter(session__team_id=filters['team_id'])

    start = parse_optional_datetime(filters.get('start'), None)
    end = parse_optional_datetime(filters.get('end'), None, end_of_day=True)
    if start:
        records = records.filter(session__scheduled_at__gte=start)
    if end:
        records = records.filter(session__scheduled_at__lte=end)

    items = []
    for record in records.order_by('-session__scheduled_at')[:limit]:
        session = record.session
        items.append(
            {
                'id': record.id,
                'attendance_status': record.status,
                'recorded_at': record.recorded_at.isoformat(),
                'session': {
                    'id': session.id,
                    'title': session.title,
                    'team': serialize_team_basic(session.team),
                    'session_type': session.session_type,
                    'scheduled_at': session.scheduled_at.isoformat(),
                    'duration_minutes': session.duration_minutes,
                    'location': session.location,
                },
            }
        )
    return items


def current_week_window():
    now = timezone.localtime()
    start_date = now.date() - timedelta(days=now.weekday())
    start = timezone.make_aware(datetime.combine(start_date, time.min), timezone.get_current_timezone())
    end = start + timedelta(days=7)
    return start, end


def weekly_attendance_summary(user, filters=None):
    if user.role == User.Role.PLAYER:
        return None

    start, end = current_week_window()
    sessions = scoped_sessions(user).filter(scheduled_at__gte=start, scheduled_at__lt=end)
    completed_sessions = sessions.filter(scheduled_at__lt=timezone.now())
    records = AttendanceRecord.objects.select_related('session', 'session__team').filter(
        session__in=completed_sessions,
        session__team__club=user.club,
    )
    previous_start = start - timedelta(days=7)
    previous_end = start
    previous_sessions = scoped_sessions(user).filter(scheduled_at__gte=previous_start, scheduled_at__lt=previous_end)
    previous_records = AttendanceRecord.objects.select_related('session', 'session__team').filter(
        session__in=previous_sessions,
        session__team__club=user.club,
    )

    present = records.filter(status__in=[AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.LATE]).count()
    late = records.filter(status=AttendanceRecord.Status.LATE).count()
    absent = records.filter(status=AttendanceRecord.Status.ABSENT).count()
    total_records = records.count()
    attendance_rate = present / total_records if total_records else None

    previous_present = previous_records.filter(
        status__in=[AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.LATE]
    ).count()
    previous_total = previous_records.count()
    previous_attendance_rate = previous_present / previous_total if previous_total else None

    pending_sessions = []
    for session in completed_sessions.prefetch_related('attendance_records').order_by('scheduled_at'):
        roster_count = TeamAssignment.objects.filter(
            team=session.team,
            role=TeamAssignment.AssignmentRole.PLAYER,
            active=True,
            user__club=user.club,
        ).count()
        recorded_count = session.attendance_records.count()
        missing_count = max(0, roster_count - recorded_count)
        if missing_count:
            pending_sessions.append(
                {
                    **serialize_session_brief(session),
                    'roster_count': roster_count,
                    'recorded_count': recorded_count,
                    'missing_count': missing_count,
                }
            )

    by_team = defaultdict(lambda: {'present': 0, 'late': 0, 'absent': 0, 'total': 0, 'team': None})
    for record in records:
        bucket = by_team[record.session.team_id]
        bucket['team'] = serialize_team_basic(record.session.team)
        bucket['total'] += 1
        if record.status in [AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.LATE]:
            bucket['present'] += 1
        if record.status == AttendanceRecord.Status.LATE:
            bucket['late'] += 1
        if record.status == AttendanceRecord.Status.ABSENT:
            bucket['absent'] += 1

    team_breakdown = []
    for bucket in by_team.values():
        team_breakdown.append(
            {
                'team': bucket['team'],
                'present': bucket['present'],
                'late': bucket['late'],
                'absent': bucket['absent'],
                'total': bucket['total'],
                'attendance_rate': bucket['present'] / bucket['total'] if bucket['total'] else None,
            }
        )
    team_breakdown.sort(key=lambda item: item['team']['display_name'])

    low_attendance_teams = [
        item
        for item in team_breakdown
        if item['total'] > 0 and item['attendance_rate'] is not None and item['attendance_rate'] < LOW_ATTENDANCE_RATE
    ]
    low_attendance_teams.sort(key=lambda item: (item['attendance_rate'], item['team']['display_name']))

    attendance_rate_delta = (
        attendance_rate - previous_attendance_rate
        if attendance_rate is not None and previous_attendance_rate is not None
        else None
    )
    if total_records == 0:
        insight = 'No completed attendance records have been submitted for this week yet.'
    elif attendance_rate_delta is not None and attendance_rate_delta <= -0.05:
        insight = f'Attendance dropped by {round(abs(attendance_rate_delta) * 100)} percentage points compared with last week.'
    elif attendance_rate_delta is not None and attendance_rate_delta >= 0.05:
        insight = f'Attendance improved by {round(attendance_rate_delta * 100)} percentage points compared with last week.'
    elif low_attendance_teams:
        team_names = join_sentence(item['team']['display_name'] for item in low_attendance_teams[:3])
        insight = f'Watch attendance for {team_names}; these teams are below the 80% weekly attendance target.'
    else:
        insight = 'Attendance is steady for assigned teams based on this week\'s submitted records.'

    return {
        'start': start.isoformat(),
        'end': end.isoformat(),
        'total_sessions': sessions.count(),
        'completed_sessions': completed_sessions.count(),
        'pending_attendance_sessions': len(pending_sessions),
        'present': present,
        'late': late,
        'absent': absent,
        'total_records': total_records,
        'attendance_rate': attendance_rate,
        'previous_attendance_rate': previous_attendance_rate,
        'attendance_rate_delta': attendance_rate_delta,
        'low_attendance_threshold': LOW_ATTENDANCE_RATE,
        'low_attendance_teams': low_attendance_teams,
        'insight': insight,
        'pending_sessions': pending_sessions,
        'team_breakdown': team_breakdown,
    }


def scoped_registrations(user, filters=None):
    filters = filters or {}
    registrations = Registration.objects.select_related('player', 'team').filter(
        team__club=user.club,
        player__club=user.club,
    )

    if user.role == User.Role.COACH:
        registrations = registrations.filter(
            team_id__in=user_team_ids(user, TeamAssignment.AssignmentRole.COACH)
        )
    elif user.role == User.Role.PLAYER:
        registrations = registrations.filter(player=user)

    if filters.get('team_id'):
        registrations = registrations.filter(team_id=filters['team_id'])

    return registrations


def registration_summary_by_team(registrations):
    grouped = {}
    for registration in registrations:
        team = serialize_team_basic(registration.team)
        bucket = grouped.setdefault(
            team['id'],
            {
                'team': team,
                'complete': 0,
                'incomplete': 0,
                'pending': 0,
                'total': 0,
                'follow_up_total': 0,
            },
        )
        bucket['total'] += 1
        if registration.status in [Registration.Status.COMPLETE, Registration.Status.INCOMPLETE, Registration.Status.PENDING]:
            bucket[registration.status] += 1
        if registration.status in [Registration.Status.INCOMPLETE, Registration.Status.PENDING]:
            bucket['follow_up_total'] += 1
    return sorted(grouped.values(), key=lambda item: (-item['follow_up_total'], item['team']['display_name']))


def weekly_registration_summary(user, filters=None):
    if user.role == User.Role.PLAYER:
        return None

    start, end = current_week_window()
    registrations = list(scoped_registrations(user, filters))
    weekly_follow_up = [
        registration
        for registration in registrations
        if registration.status in [Registration.Status.INCOMPLETE, Registration.Status.PENDING]
        and start <= registration.updated_at < end
    ]

    counts = {
        Registration.Status.COMPLETE: 0,
        Registration.Status.INCOMPLETE: 0,
        Registration.Status.PENDING: 0,
    }
    for registration in registrations:
        if registration.status in counts:
            counts[registration.status] += 1

    follow_up_total = counts[Registration.Status.INCOMPLETE] + counts[Registration.Status.PENDING]
    weekly_by_team = registration_summary_by_team(weekly_follow_up)
    if follow_up_total == 0:
        insight = 'All tracked registrations are complete.'
    elif weekly_by_team:
        top_team = weekly_by_team[0]
        insight = (
            f"{top_team['team']['display_name']} has the most registration follow-up updated this week "
            f"with {top_team['follow_up_total']} {pluralize(top_team['follow_up_total'], 'player')}."
        )
    else:
        insight = (
            f"{follow_up_total} {pluralize(follow_up_total, 'registration')} still need follow-up, "
            'but none were updated this week.'
        )

    return {
        'start': start.isoformat(),
        'end': end.isoformat(),
        'tracked_players': len(registrations),
        'complete': counts[Registration.Status.COMPLETE],
        'incomplete': counts[Registration.Status.INCOMPLETE],
        'pending': counts[Registration.Status.PENDING],
        'follow_up_total': follow_up_total,
        'weekly_follow_up_total': len(weekly_follow_up),
        'by_team': registration_summary_by_team(registrations),
        'weekly_follow_up_by_team': weekly_by_team,
        'insight': insight,
    }


def visible_announcements_for_user(user):
    announcements = Announcement.objects.select_related('team', 'created_by').prefetch_related(
        'target_teams',
        'target_coaches',
        'target_players',
    )
    club_scope = (
        Q(created_by__club=user.club)
        | Q(team__club=user.club)
        | Q(target_teams__club=user.club)
        | Q(target_coaches__club=user.club)
        | Q(target_players__club=user.club)
    )
    announcements = announcements.filter(club_scope)

    if user.role == User.Role.ADMIN:
        return announcements.distinct()

    if user.role == User.Role.COACH:
        team_ids = user_team_ids(user, TeamAssignment.AssignmentRole.COACH)
        return announcements.filter(
            Q(target_audience=Announcement.TargetAudience.ALL)
            | Q(target_audience=Announcement.TargetAudience.TEAMS, target_teams__id__in=team_ids)
            | Q(target_audience=Announcement.TargetAudience.COACHES, target_coaches=user)
            | Q(team_id__in=team_ids)
        ).distinct()

    team_ids = user_team_ids(user, TeamAssignment.AssignmentRole.PLAYER)
    return announcements.filter(
        Q(target_audience=Announcement.TargetAudience.ALL)
        | Q(target_audience=Announcement.TargetAudience.TEAMS, target_teams__id__in=team_ids)
        | Q(target_audience=Announcement.TargetAudience.PLAYERS, target_players=user)
        | Q(team_id__in=team_ids)
    ).distinct()


def announcement_audience_label(announcement):
    if announcement.target_audience == Announcement.TargetAudience.ALL:
        return 'All club members'
    if announcement.target_audience == Announcement.TargetAudience.COACHES:
        coaches = list(announcement.target_coaches.all())
        if not coaches:
            return 'Selected coaches'
        names = [coach.get_full_name() or coach.username for coach in coaches]
        return 'Coaches: ' + ', '.join(names)
    if announcement.target_audience == Announcement.TargetAudience.PLAYERS:
        players = list(announcement.target_players.all())
        if not players:
            return 'Selected players'
        names = [player.get_full_name() or player.username for player in players]
        return 'Players: ' + ', '.join(names)

    teams = list(announcement.target_teams.all())
    if not teams and announcement.team:
        teams = [announcement.team]
    if not teams:
        return 'Selected teams'
    return 'Teams: ' + ', '.join(serialize_team_basic(team)['display_name'] for team in teams)


def announcement_highlights(user, *, limit=5):
    return [
        {
            'id': announcement.id,
            'title': announcement.title,
            'content': announcement.content,
            'priority': announcement.priority,
            'created_at': announcement.created_at.isoformat(),
            'audience_label': announcement_audience_label(announcement),
            'target_audience': announcement.target_audience,
        }
        for announcement in visible_announcements_for_user(user).order_by('-is_pinned', '-created_at')[:limit]
    ]


def announcement_lookup(user, filters=None, *, limit=5):
    filters = filters or {}
    announcements = visible_announcements_for_user(user)
    if filters.get('team_id'):
        announcements = announcements.filter(
            Q(team_id=filters['team_id']) | Q(target_teams__id=filters['team_id'])
        )

    return [
        {
            'id': announcement.id,
            'title': announcement.title,
            'content': announcement.content,
            'priority': announcement.priority,
            'created_at': announcement.created_at.isoformat(),
            'audience_label': announcement_audience_label(announcement),
            'target_audience': announcement.target_audience,
            'is_pinned': announcement.is_pinned,
        }
        for announcement in announcements.order_by('-is_pinned', '-created_at').distinct()[:limit]
    ]


def formation_status(user, filters=None):
    filters = filters or {}
    team_ids = scoped_team_ids(user)
    formations = (
        TeamFormation.objects.select_related('team', 'published_by', 'updated_by')
        .prefetch_related('slots__player')
        .filter(club=user.club, team_id__in=team_ids)
    )
    if filters.get('team_id'):
        formations = formations.filter(team_id=filters['team_id'])

    if user.role == User.Role.PLAYER:
        formations = formations.filter(status=TeamFormation.Status.PUBLISHED)
    elif user.role == User.Role.ADMIN:
        formations = formations.filter(status=TeamFormation.Status.PUBLISHED)

    results = []
    for formation in formations.order_by('team__name', 'status'):
        slots = []
        for slot in formation.slots.select_related('player').all():
            include_note = user.role in [User.Role.COACH, User.Role.ADMIN] or slot.player_id == user.id
            slots.append(
                {
                    'slot': slot.slot,
                    'label': slot.label,
                    'note': slot.note if include_note else '',
                    'has_note': bool(slot.note),
                    'player': {
                        'id': slot.player_id,
                        'name': slot.player.get_full_name() or slot.player.username,
                        'email': slot.player.email,
                        'jersey_number': slot.player.jersey_number,
                    },
                }
            )

        results.append(
            {
                'id': formation.id,
                'status': formation.status,
                'formation_type': formation.formation_type,
                'published_at': formation.published_at.isoformat() if formation.published_at else None,
                'updated_at': formation.updated_at.isoformat(),
                'team': serialize_team_basic(formation.team),
                'coach': {
                    'id': formation.published_by_id or formation.updated_by_id,
                    'name': (
                        (formation.published_by or formation.updated_by).get_full_name()
                        or (formation.published_by or formation.updated_by).username
                    )
                    if (formation.published_by or formation.updated_by)
                    else 'Coach',
                },
                'slots': slots,
            }
        )
    return results


def weekly_sessions_by_team(sessions):
    grouped = {}
    for session in sessions:
        team_id = session['team']['id']
        bucket = grouped.setdefault(
            team_id,
            {
                'team': session['team'],
                'session_count': 0,
                'sessions': [],
            },
        )
        bucket['session_count'] += 1
        bucket['sessions'].append(session)
    return list(grouped.values())


def dashboard_summary(user, filters=None):
    filters = filters or {}
    sessions, start, end = upcoming_sessions(user, filters, limit=50)
    return {
        'role': user.role,
        'window': {
            'start': start.isoformat(),
            'end': end.isoformat(),
        },
        'upcoming_sessions': sessions,
        'weekly_sessions_by_team': weekly_sessions_by_team(sessions),
        'pending_attendance_submissions': pending_attendance_submissions(user, filters),
        'attendance_trends': attendance_trends(user, filters),
        'coach_workload': coach_workload(user, filters) if user.role in [User.Role.COACH, User.Role.ADMIN] else [],
        'weekly_attendance_summary': weekly_attendance_summary(user, filters)
        if user.role in [User.Role.COACH, User.Role.ADMIN]
        else None,
        'weekly_registration_summary': weekly_registration_summary(user, filters)
        if user.role in [User.Role.COACH, User.Role.ADMIN]
        else None,
        'announcement_highlights': announcement_highlights(user),
    }


def join_sentence(parts):
    parts = [str(part) for part in parts if part]
    if not parts:
        return ''
    if len(parts) == 1:
        return parts[0]
    if len(parts) == 2:
        return f'{parts[0]} and {parts[1]}'
    return ', '.join(parts[:-1]) + f', and {parts[-1]}'


def pluralize(count, singular, plural=None):
    return singular if count == 1 else (plural or f'{singular}s')


def user_display_name(user):
    return user.get_full_name() or user.username


def format_window(summary):
    start = parse_datetime(summary.get('start') or '')
    end = parse_datetime(summary.get('end') or '')
    if not start or not end:
        return ''
    start_label = timezone.localtime(start).strftime('%b %d')
    end_label = timezone.localtime(end).strftime('%b %d')
    return f'{start_label} to {end_label}'


def format_rate(value):
    return f'{round(value * 100)}%' if isinstance(value, float) else 'no calculated rate'


def response_summary_phrase(summary):
    if not isinstance(summary, dict):
        return ''
    pieces = []
    labels = {'yes': 'attending', 'late': 'late', 'no': 'out', 'pending': 'pending'}
    for key, label in labels.items():
        value = summary.get(key, 0)
        if value:
            pieces.append(f'{value} {label}')
    return join_sentence(pieces)


def role_help_answer(user):
    name = user_display_name(user).split()[0]
    if user.role == User.Role.PLAYER:
        examples = [
            'What is my next session?',
            'What is my registration status?',
            'Show my attendance history',
            'Do I have a formation note?',
        ]
        scope = 'your team schedule, your registration, your attendance history, announcements, and published formation notes'
    elif user.role == User.Role.COACH:
        examples = [
            'Which players have pending registration?',
            'What is my team attendance rate this week?',
            'Book AUB Men Varsity practice tomorrow at 6pm in Main Gym',
            'Announce to my team that practice starts early',
        ]
        scope = 'your assigned teams, attendance trends, registration follow-up, calendar sessions, announcements, and team formations'
    else:
        examples = [
            'Show upcoming sessions by team',
            'Which coach has the most sessions next week?',
            'Show incomplete registrations',
            'What announcements were posted?',
        ]
        scope = 'club-wide schedules, coach workload, registrations, announcements, audit-backed admin data, and published formations'

    return f"{name}, I can answer from {scope}. Try: {join_sentence(examples)}."


def session_phrase(session):
    when = timezone.localtime(parse_datetime(session['scheduled_at'])).strftime('%a, %b %d at %I:%M %p')
    team = session['team']['display_name']
    location = session.get('location') or 'location TBA'
    rsvps = response_summary_phrase(session.get('response_summary'))
    rsvp_suffix = f' ({rsvps})' if rsvps else ''
    return f"{session['title']} for {team} on {when} at {location}{rsvp_suffix}"


def session_detail_phrase(session):
    details = [session_phrase(session), f"{session.get('duration_minutes', 0)} minutes"]
    if session.get('opponent'):
        details.append(f"opponent: {session['opponent']}")
    if session.get('description'):
        details.append(f"notes: {session['description']}")
    return '; '.join(details)


def coach_workload_phrase(item):
    coach = item['coach']['name']
    teams = join_sentence(team['display_name'] for team in item.get('teams', [])) or 'no assigned teams'
    session_count = item.get('session_count', 0)
    return f"{coach} has {session_count} {pluralize(session_count, 'session')} across {item.get('team_count', 0)} assigned {pluralize(item.get('team_count', 0), 'team')}: {teams}"


def coach_assignment_phrase(item, *, viewer_is_coach=False):
    coach = item['coach']['name']
    teams = join_sentence(team['display_name'] for team in item.get('teams', []))
    if not teams:
        return f'{coach} does not currently have assigned teams in the records I can access'
    prefix = f'{coach}, you are' if viewer_is_coach else f'{coach} is'
    return f"{prefix} assigned to {item['team_count']} {pluralize(item['team_count'], 'team')}: {teams}"


def registration_phrase(item):
    team = item['team']['display_name']
    status = str(item['status']).replace('_', ' ')
    docs = f"{item.get('completed_documents', 0)}/{item.get('total_documents', 0)} documents"
    return f"{item['player']['name']} ({team}) is {status} with {docs}"


def attendance_history_phrase(item):
    session = item['session']
    status = str(item['attendance_status']).replace('_', ' ')
    when = timezone.localtime(parse_datetime(session['scheduled_at'])).strftime('%a, %b %d')
    return f"{status} for {session['title']} on {when}"


def announcement_phrase(item):
    when = timezone.localtime(parse_datetime(item['created_at'])).strftime('%b %d')
    priority = item.get('priority', 'normal')
    priority_prefix = f'{priority} priority ' if priority != 'normal' else ''
    content = item.get('content') or ''
    preview = content[:120].rstrip() + ('...' if len(content) > 120 else '')
    return f"{priority_prefix}{item['title']} on {when} for {item['audience_label']}: {preview}"


def formation_phrase(item, user):
    team = item['team']['display_name']
    status = item['status']
    formation_type = item['formation_type']
    slots = item.get('slots', [])
    named_players = join_sentence(
        f"#{slot['player']['jersey_number']} {slot['player']['name']}" if slot['player'].get('jersey_number') else slot['player']['name']
        for slot in slots[:6]
    )
    base = f"{team} has a {status} {formation_type} formation"
    if named_players:
        base += f' with {named_players}'
    if user.role == User.Role.PLAYER:
        player_slot = next((slot for slot in slots if slot['player']['id'] == user.id), None)
        if player_slot:
            label = player_slot.get('label') or f"slot {player_slot['slot']}"
            base += f". Your listed role is {label}"
            if player_slot.get('note'):
                base += f", and your coach note says: {player_slot['note']}"
            elif player_slot.get('has_note'):
                base += ', and there is a coach note on that slot'
    return base


def status_counts(items):
    counts = {'complete': 0, 'incomplete': 0, 'pending': 0}
    for item in items:
        status = item.get('status')
        if status in counts:
            counts[status] += 1
    return counts


def registration_by_team(items):
    grouped = {}
    for item in items:
        team = item['team']
        bucket = grouped.setdefault(
            team['id'],
            {'team': team, 'complete': 0, 'incomplete': 0, 'pending': 0, 'total': 0},
        )
        status = item.get('status')
        if status in ['complete', 'incomplete', 'pending']:
            bucket[status] += 1
        bucket['total'] += 1
    return sorted(grouped.values(), key=lambda item: item['team']['display_name'])


def session_summary_by_team(items):
    grouped = {}
    for session in items:
        team = session['team']
        bucket = grouped.setdefault(team['id'], {'team': team, 'session_count': 0, 'sessions': []})
        bucket['session_count'] += 1
        bucket['sessions'].append(session)
    return sorted(grouped.values(), key=lambda item: (-item['session_count'], item['team']['display_name']))


def assistant_action_teams(user):
    teams = Team.objects.filter(club=user.club)
    if user.role == User.Role.COACH:
        teams = teams.filter(
            assignments__user=user,
            assignments__role=TeamAssignment.AssignmentRole.COACH,
            assignments__active=True,
        )
    elif user.role != User.Role.ADMIN:
        teams = Team.objects.none()
    return list(teams.distinct().order_by('name', 'age_group'))


def find_action_team(user, filters, question):
    teams = assistant_action_teams(user)
    if not teams:
        return None

    try:
        team_id = int(filters.get('team_id'))
    except (TypeError, ValueError):
        team_id = None
    if team_id:
        for team in teams:
            if team.id == team_id:
                return team

    normalized = (question or '').lower()
    for team in teams:
        candidates = {
            team.name.lower(),
            get_team_display_name(team).lower(),
            f'{team.name} {team.age_group}'.strip().lower(),
        }
        if any(candidate and candidate in normalized for candidate in candidates):
            return team

    if len(teams) == 1:
        return teams[0]
    return None


def action_time_from_question(question, filters):
    normalized = (question or '').lower()
    now = timezone.localtime()
    parsed = None

    if 'tomorrow' in normalized:
        parsed = now + timedelta(days=1)
    elif 'today' in normalized or 'tonight' in normalized:
        parsed = now
    else:
        parsed = parse_optional_datetime(filters.get('start'))
        if parsed is None:
            date_match = re.search(r'\b(20\d{2}-\d{2}-\d{2})\b', question or '')
            if date_match:
                parsed = parse_optional_datetime(date_match.group(1))

    time_match = re.search(r'(?:\bat\b|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b', question or '', flags=re.IGNORECASE)
    if time_match:
        hour = int(time_match.group(1))
        minute = int(time_match.group(2) or 0)
        meridiem = (time_match.group(3) or '').lower()
        if meridiem == 'pm' and hour < 12:
            hour += 12
        elif meridiem == 'am' and hour == 12:
            hour = 0
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            base = parsed or now
            parsed = base.replace(hour=hour, minute=minute, second=0, microsecond=0)

    return parsed


def action_duration_from_question(question):
    match = re.search(r'(\d{1,3})\s*(hour|hours|hr|hrs|min|mins|minute|minutes)\b', question or '', flags=re.IGNORECASE)
    if not match:
        return 90
    amount = int(match.group(1))
    unit = match.group(2).lower()
    if unit.startswith('hour') or unit in {'hr', 'hrs'}:
        return min(amount * 60, 360)
    return min(max(amount, 15), 360)


def action_location_from_question(question, filters):
    if filters.get('location'):
        return str(filters['location']).strip()[:120]

    text = question or ''
    for pattern in [
        r'\bin\s+(.+?)(?:\s+\bat\b|\s+\bon\b|\s+tomorrow\b|\s+today\b|\s+tonight\b|$)',
        r'\bat\s+([A-Za-z][^,.]+?)(?:\s+\bat\s+\d|\s+\bon\b|\s+tomorrow\b|\s+today\b|\s+tonight\b|$)',
    ]:
        match = re.search(pattern, text, flags=re.IGNORECASE)
        if match:
            location = match.group(1).strip(' .,:;')
            if location and not re.fullmatch(r'\d{1,2}(?::\d{2})?\s*(?:am|pm)?', location, flags=re.IGNORECASE):
                return location[:120]
    return ''


def action_opponent_from_question(question):
    match = re.search(r'\b(?:vs|versus|against)\s+([^,.]+)', question or '', flags=re.IGNORECASE)
    return match.group(1).strip()[:120] if match else ''


def action_session_type_from_question(question):
    normalized = (question or '').lower()
    if 'friendly' in normalized:
        return Session.SessionType.FRIENDLY
    if any(token in normalized for token in ['match', 'game', ' vs ', ' versus ', ' against ']):
        return Session.SessionType.MATCH
    return Session.SessionType.PRACTICE


def build_create_session_action(user, question, filters):
    team = find_action_team(user, filters, question)
    scheduled_at = action_time_from_question(question, filters)
    location = action_location_from_question(question, filters)
    session_type = action_session_type_from_question(question)
    opponent = action_opponent_from_question(question)
    missing = []

    if not team:
        missing.append('team')
    if not scheduled_at:
        missing.append('date/time')
    if not location:
        missing.append('location')

    if missing:
        return None, missing

    title = (
        f'{team.name} vs {opponent}'
        if session_type == Session.SessionType.MATCH and opponent
        else f'{team.name} {session_type.title()}'
    )
    payload = {
        'team_id': team.id,
        'title': title,
        'session_type': session_type,
        'scheduled_at': scheduled_at.isoformat(),
        'duration_minutes': action_duration_from_question(question),
        'location': location,
        'opponent': opponent,
        'description': 'Created from an assistant draft.',
    }
    return {
        'type': 'create_session',
        'label': 'Create calendar session',
        'description': f'{title} on {scheduled_at.strftime("%b %d at %I:%M %p")} at {location}.',
        'payload': payload,
        'confirmation': 'Create this session on the calendar and notify the team?',
    }, []


def announcement_content_from_question(question):
    text = (question or '').strip()
    patterns = [
        r'(?:announce|announcement|notify|tell(?: the)?(?: team| players)?|send(?: an)?(?: update| message)?)(?:\s+to\s+[^:]+?)?(?:\s+that|:)\s+(.+)$',
        r'(?:make|create|publish)\s+(?:an?\s+)?announcement(?:\s+to\s+[^:]+?)?(?:\s+that|:)\s+(.+)$',
        r'(?:announce|announcement|notify|tell(?: the)?(?: team| players)?|send(?: an)?(?: update| message)?)\s+(.+)$',
    ]
    for pattern in patterns:
        match = re.search(pattern, text, flags=re.IGNORECASE)
        if match:
            return match.group(1).strip(' .')
    return ''


def build_create_announcement_action(user, question, filters):
    team = find_action_team(user, filters, question)
    content = announcement_content_from_question(question)
    missing = []

    if not content:
        missing.append('announcement text')
    if user.role == User.Role.COACH and not team:
        missing.append('team')

    if missing:
        return None, missing

    priority = Announcement.Priority.URGENT if any(token in (question or '').lower() for token in ['urgent', 'important', 'asap']) else Announcement.Priority.NORMAL
    if team:
        target_audience = Announcement.TargetAudience.TEAMS
        team_ids = [team.id]
        target_label = get_team_display_name(team)
    else:
        target_audience = Announcement.TargetAudience.ALL
        team_ids = []
        target_label = 'all club members'

    title = content[:54].rstrip() + ('...' if len(content) > 54 else '')
    payload = {
        'target_audience': target_audience,
        'team_ids': team_ids,
        'coach_ids': [],
        'title': title or 'Club announcement',
        'content': content,
        'priority': priority,
        'is_pinned': False,
    }
    return {
        'type': 'create_announcement',
        'label': 'Publish announcement',
        'description': f'Announcement to {target_label}: {content}',
        'payload': payload,
        'confirmation': 'Publish this announcement to the selected audience?',
    }, []


def assistant_actions(user, intent, question, filters):
    if intent == 'create_session':
        action, missing = build_create_session_action(user, question, filters)
    elif intent == 'create_announcement':
        action, missing = build_create_announcement_action(user, question, filters)
    else:
        return [], []

    return ([action] if action else []), missing


def build_natural_answer(user, intent, items, summary=None, warnings=None, question=''):
    summary = summary or {}
    warnings = warnings or []
    if summary.get('access_denied'):
        return "I can't show that information because it is outside your allowed club or role access."

    if intent == 'general_help':
        if is_general_assistant_question(question):
            return 'Hi! ' + role_help_answer(user)
        return role_help_answer(user)

    if intent == 'upcoming_sessions':
        if not items:
            window = format_window(summary)
            window_text = f' from {window}' if window else ''
            return f"I checked the schedule I'm allowed to access{window_text}, but I couldn't find matching upcoming sessions."
        sample = join_sentence(session_phrase(session) for session in items[:3])
        extra = len(items) - 3
        window = format_window(summary)
        window_text = f' for {window}' if window else ''
        suffix = f' There are {extra} more in the result list below.' if extra > 0 else ''
        next_label = 'Your next one is' if user.role == User.Role.PLAYER else 'The next one is'
        return f"I checked the schedule I can access{window_text} and found {len(items)} upcoming {pluralize(len(items), 'session')}. {next_label}: {sample}.{suffix}"

    if intent == 'session_logistics':
        if not items:
            return "I checked the session records I'm allowed to access, but I couldn't find matching logistics for that request."
        sample = join_sentence(session_detail_phrase(session) for session in items[:2])
        return f'Here are the session details I found from the club schedule: {sample}.'

    if intent == 'club_sessions':
        if not items:
            return "I checked your club schedule, but I couldn't find matching sessions for that window."
        by_team = summary.get('by_team') or []
        normalized = (question or '').lower()
        if by_team and any(token in normalized for token in ['most', 'highest', 'imbalance']):
            busiest = by_team[0]
            return f"{busiest['team']['display_name']} has the highest upcoming session load with {busiest['session_count']} {pluralize(busiest['session_count'], 'session')} in the selected window."
        if by_team:
            sample = join_sentence(
                f"{item['team']['display_name']} has {item['session_count']} {pluralize(item['session_count'], 'session')}"
                for item in by_team[:4]
            )
            window = format_window(summary)
            window_text = f' for {window}' if window else ''
            return f'I grouped the upcoming sessions by team{window_text}: {sample}.'
        return f"I found {len(items)} club {pluralize(len(items), 'session')} in the selected window. The first matches are {join_sentence(session_phrase(session) for session in items[:3])}."

    if intent == 'absence_threshold':
        threshold = summary.get('threshold', DEFAULT_ABSENCE_THRESHOLD)
        if not items:
            return f"I checked the attendance records I'm allowed to access; no players are at or above {threshold} recorded absences for that period."
        sample = join_sentence(
            f"{item['player']['name']} with {item['absence_count']} {pluralize(item['absence_count'], 'absence')}"
            for item in items[:4]
        )
        return f'Based on recorded attendance, {len(items)} {pluralize(len(items), "player")} met the {threshold}-absence threshold: {sample}. Follow up with them before eligibility or competition checks.'

    if intent == 'attendance_trends':
        total = summary.get('total', 0)
        if not total:
            return "I checked the attendance records I'm allowed to access, but there is not enough recorded attendance for that period yet."
        rate = summary.get('attendance_rate')
        rate_label = format_rate(rate)
        per_team = summary.get('per_team') or items
        delta = summary.get('attendance_rate_delta')
        delta_text = ''
        if isinstance(delta, float):
            direction = 'up' if delta >= 0 else 'down'
            delta_text = f' That is {direction} {round(abs(delta) * 100)} percentage points from the previous matching period.'
        normalized = (question or '').lower()
        if per_team and 'lowest' in normalized:
            ranked = [item for item in per_team if item.get('attendance_rate') is not None]
            ranked.sort(key=lambda item: (item['attendance_rate'], item['team']['display_name']))
            if ranked:
                lowest = ranked[0]
                return f"{lowest['team']['display_name']} has the lowest attendance rate for the selected period at {round(lowest['attendance_rate'] * 100)}%, based on {lowest['total']} recorded {pluralize(lowest['total'], 'attendance record')}."
        if per_team and 'dropped' in normalized:
            dropped = [
                item
                for item in per_team
                if item.get('attendance_rate_delta') is not None and item['attendance_rate_delta'] < 0
            ]
            dropped.sort(key=lambda item: item['attendance_rate_delta'])
            if dropped:
                sample = join_sentence(
                    f"{item['team']['display_name']} dropped {round(abs(item['attendance_rate_delta']) * 100)} points"
                    for item in dropped[:3]
                )
                return f'I compared attendance with the previous matching period: {sample}.'
        if per_team:
            sample = join_sentence(
                f"{item['team']['display_name']} is at {round(item['attendance_rate'] * 100)}%"
                for item in per_team[:4]
                if item.get('attendance_rate') is not None
            )
            if sample:
                return f"The club attendance rate for the selected period is {rate_label}. Team rates: {sample}.{delta_text}"
        return f"The attendance rate for the selected period is {rate_label}, based on {total} recorded {pluralize(total, 'attendance record')}.{delta_text}"

    if intent == 'attendance_history':
        if not items:
            return "I checked your attendance records, but I couldn't find recorded attendance for your account in that window."
        sample = join_sentence(attendance_history_phrase(item) for item in items[:5])
        extra = len(items) - 5
        suffix = f' There are {extra} more records in the result list below.' if extra > 0 else ''
        totals = f"{summary.get('present', 0)} present, {summary.get('late', 0)} late, and {summary.get('absent', 0)} absent"
        return f'Here is your attendance history from the club records: {sample}. Summary: {totals}.{suffix}'

    if intent == 'coach_lookup':
        normalized = (question or '').lower()
        if not items:
            return "I checked the coaches and sessions I'm allowed to access, but I couldn't find a matching coach workload result."
        if any(token in normalized for token in ['which users', 'all coaches', 'coach role', 'coach accounts', 'list coaches']):
            sample = join_sentence(
                f"{item['coach']['name']} ({item['coach']['email']})"
                for item in items[:6]
            )
            return f'The coach accounts in your club records are: {sample}.'
        if any(token in normalized for token in ['most', 'highest', 'busiest', 'top']):
            sample = join_sentence(f"{item['coach']['name']} with {item['session_count']} {pluralize(item['session_count'], 'session')}" for item in items)
            return f'For the selected schedule window, the highest workload is {sample}.'
        sample = join_sentence(coach_workload_phrase(item) for item in items[:4])
        return f'Here is the sessions-per-coach view from your club records: {sample}.'

    if intent == 'coach_assignments':
        if not items:
            return "I checked the team assignments I'm allowed to access, but I couldn't find matching coach assignments."
        viewer_is_coach = user.role == User.Role.COACH
        sample = join_sentence(coach_assignment_phrase(item, viewer_is_coach=viewer_is_coach) for item in items)
        return f'According to your club records, {sample}.'

    if intent == 'registration_followup':
        if not items:
            return "I checked the registration records I'm allowed to access; there are no registrations matching that request."
        counts = summary.get('status_counts') or status_counts(items)
        normalized = (question or '').lower()
        if 'complete' in normalized and 'incomplete' not in normalized:
            complete = counts.get('complete', 0)
            return f"There are {complete} complete {pluralize(complete, 'registration')} in the records I can access."
        sample = join_sentence(registration_phrase(item) for item in items[:5])
        if 'status' in normalized:
            return f"I found these registration status records: {sample}. Totals are {counts.get('complete', 0)} complete, {counts.get('incomplete', 0)} incomplete, and {counts.get('pending', 0)} pending."
        extra = len(items) - 5
        suffix = f' There are {extra} more in the result list below.' if extra > 0 else ''
        return f"I found {len(items)} {pluralize(len(items), 'player')} needing registration follow-up: {sample}. Totals are {counts.get('incomplete', 0)} incomplete and {counts.get('pending', 0)} pending.{suffix}"

    if intent == 'player_registration_status':
        if not items:
            return "I checked your registration records, but I couldn't find a registration status for your account."
        sample = join_sentence(registration_phrase(item) for item in items)
        return f'Here is your registration status from the club records: {sample}.'

    if intent == 'announcement_lookup':
        if not items:
            return "I checked the announcements you are allowed to see, but there are no matching announcements right now."
        sample = join_sentence(announcement_phrase(item) for item in items[:4])
        extra = len(items) - 4
        suffix = f' There are {extra} more announcements in the result list below.' if extra > 0 else ''
        return f'Here are the latest announcements visible to you: {sample}.{suffix}'

    if intent == 'formation_status':
        if not items:
            if user.role == User.Role.PLAYER:
                return "I checked your team formation records, but there is no published formation for your team yet."
            return "I checked the formation records I can access, but there is no matching formation yet."
        sample = join_sentence(formation_phrase(item, user) for item in items[:3])
        extra = len(items) - 3
        suffix = f' There are {extra} more formation records below.' if extra > 0 else ''
        return f'Here is the team formation information I found: {sample}.{suffix}'

    if intent == 'create_session':
        missing = summary.get('missing') or []
        if summary.get('access_denied'):
            return 'Calendar booking through the assistant is available to coaches and admins only.'
        if missing:
            return f"I can draft a calendar session, but I still need: {join_sentence(missing)}. Include the missing details in one message and I will prepare the draft."
        action = summary.get('action_preview')
        if action:
            return f"I prepared a calendar session draft for {action}. Review it below, then confirm to create it and notify the team."
        return 'I prepared a calendar session draft. Review it below, then confirm to create it and notify the team.'

    if intent == 'create_announcement':
        missing = summary.get('missing') or []
        if summary.get('access_denied'):
            return 'Announcement drafting through the assistant is available to coaches and admins only.'
        if missing:
            return f"I can draft an announcement, but I still need: {join_sentence(missing)}. Tell me the audience and message, and I will prepare the draft."
        action = summary.get('action_preview')
        if action:
            return f"I prepared an announcement draft for {action}. Review it below, then confirm to publish it."
        return 'I prepared an announcement draft. Review it below, then confirm to publish it.'

    return role_help_answer(user)


def assistant_response(user, question, explicit_intent=None, filters=None):
    filters = filters or {}
    warnings = []
    parser_source = 'deterministic'
    parser_model = None

    if explicit_intent in SUPPORTED_ASSISTANT_INTENTS:
        intent = explicit_intent
        parser_source = 'request'
    else:
        parsed_request = parse_with_gemini(user, question)
        parser_source = parsed_request.source
        parser_model = parsed_request.model
        if parsed_request.warning:
            warnings.append(parsed_request.warning)

        if parsed_request.intent:
            intent = parsed_request.intent
            filters = merge_assistant_filters(parsed_request.filters, filters)
        else:
            intent = resolve_intent(question, explicit_intent, user)

    filters = apply_question_context_filters(user, question, filters, intent)
    summary = {}
    items = []
    actions = []

    if intent == 'general_help':
        summary = {}
        items = []
    elif intent == 'create_session':
        if user.role not in [User.Role.COACH, User.Role.ADMIN]:
            warnings.append('Calendar booking through the assistant is available to coaches and admins only.')
            summary = {'count': 0, 'access_denied': True}
        else:
            actions, missing = assistant_actions(user, intent, question, filters)
            summary = {
                'count': len(actions),
                'missing': missing,
                'action_preview': actions[0]['description'] if actions else '',
            }
    elif intent == 'create_announcement':
        if user.role not in [User.Role.COACH, User.Role.ADMIN]:
            warnings.append('Announcement drafting through the assistant is available to coaches and admins only.')
            summary = {'count': 0, 'access_denied': True}
        else:
            actions, missing = assistant_actions(user, intent, question, filters)
            summary = {
                'count': len(actions),
                'missing': missing,
                'action_preview': actions[0]['description'] if actions else '',
            }
    elif intent == 'upcoming_sessions':
        items, start, end = upcoming_sessions(user, filters, limit=10)
        summary = {'count': len(items), 'start': start.isoformat(), 'end': end.isoformat()}
    elif intent == 'session_logistics':
        items = session_logistics(user, filters, question=question)
        summary = {'count': len(items)}
    elif intent == 'club_sessions':
        if user.role != User.Role.ADMIN:
            warnings.append('Club-wide session queries are available to admins only.')
            summary = {'count': 0, 'access_denied': True}
            items = []
        else:
            items, start, end = upcoming_sessions(user, filters, limit=20)
            by_team = session_summary_by_team(items)
            summary = {
                'count': len(items),
                'start': start.isoformat(),
                'end': end.isoformat(),
                'by_team': by_team,
            }
    elif intent == 'absence_threshold':
        if user.role == User.Role.PLAYER:
            warnings.append('Absence-threshold follow-up is available to coaches and admins only.')
            summary = {'count': 0, 'access_denied': True}
            items = []
        else:
            threshold = parse_assistant_threshold(question, filters)
            items = players_at_absence_threshold(user, filters, threshold=threshold)
            summary = {'threshold': threshold, 'count': len(items)}
    elif intent == 'attendance_trends':
        if user.role == User.Role.PLAYER:
            warnings.append('Attendance trend summaries are available to coaches and admins only.')
            summary = {'count': 0, 'access_denied': True}
            items = []
        else:
            trend = attendance_trends(user, filters)
            summary = trend
            items = trend['per_team']
    elif intent == 'attendance_history':
        if user.role != User.Role.PLAYER:
            warnings.append('Personal attendance history is available to players only.')
            summary = {'count': 0, 'access_denied': True}
            items = []
        else:
            items = player_attendance_history(user, filters)
            summary = {
                'count': len(items),
                'present': sum(1 for item in items if item['attendance_status'] == AttendanceRecord.Status.PRESENT),
                'late': sum(1 for item in items if item['attendance_status'] == AttendanceRecord.Status.LATE),
                'absent': sum(1 for item in items if item['attendance_status'] == AttendanceRecord.Status.ABSENT),
            }
    elif intent == 'coach_lookup':
        if user.role != User.Role.ADMIN:
            warnings.append('Coach lookup is available to admins only.')
            summary = {'count': 0, 'access_denied': True}
            items = []
        else:
            items = coach_workload(user, filters, question)
            summary = {'count': len(items)}
            normalized = (question or '').lower()
            if items and any(token in normalized for token in ['most', 'highest', 'busiest', 'top']):
                summary['top_session_count'] = items[0]['session_count']
    elif intent == 'coach_assignments':
        if user.role == User.Role.PLAYER:
            warnings.append('Coach assignment queries are available to coaches and admins only.')
            items = []
            summary = {'count': 0, 'access_denied': True}
        else:
            items = coach_assignments(user, filters, question)
            summary = {'count': len(items)}
    elif intent == 'registration_followup':
        if user.role == User.Role.PLAYER:
            warnings.append('Registration follow-up queries are available to coaches and admins only.')
            items = []
            summary = {'count': 0, 'access_denied': True}
        else:
            items = registration_followup(user, filters, question)
            summary = {
                'count': len(items),
                'status_counts': status_counts(items),
                'by_team': registration_by_team(items),
            }
    elif intent == 'player_registration_status':
        if user.role != User.Role.PLAYER:
            warnings.append('Personal registration status is available to players only.')
            items = []
            summary = {'count': 0, 'access_denied': True}
        else:
            items = player_registration_status(user, filters)
            summary = {'count': len(items)}
    elif intent == 'announcement_lookup':
        items = announcement_lookup(user, filters)
        summary = {'count': len(items)}
    elif intent == 'formation_status':
        items = formation_status(user, filters)
        summary = {'count': len(items)}
    else:
        warnings.append('Unsupported assistant intent.')
    answer = build_natural_answer(user, intent, items, summary, warnings, question)

    return {
        'intent': intent,
        'answer': answer,
        'summary': summary,
        'items': items,
        'actions': actions,
        'warnings': warnings,
        'parser': {
            'source': parser_source,
            'model': parser_model,
        },
    }

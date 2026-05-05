import json
import re
from datetime import timedelta
from functools import wraps

from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.db import transaction
from django.db.models import Count, Prefetch, Q, Sum
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.text import slugify
from django.views.decorators.csrf import csrf_exempt

from config.middleware import ApiException
from .club_insights import (
    announcement_audience_label,
    assistant_response,
    dashboard_summary,
    visible_announcements_for_user,
)
from core.models import (
    AdminAuditLog,
    Announcement,
    AttendanceRecord,
    AuthToken,
    Club,
    EmergencyContact,
    PlayerGameStat,
    ProfileFieldRequirement,
    RSVP,
    Registration,
    Session,
    Team,
    TeamAssignment,
    TeamFormation,
    TeamFormationSlot,
    User,
)

SESSION_RSVP_PREFETCH = Prefetch(
    'rsvps',
    queryset=RSVP.objects.select_related('player', 'player__emergency_contact').order_by(
        'player__first_name',
        'player__last_name',
        'player__username',
    ),
)

SESSION_ATTENDANCE_PREFETCH = Prefetch(
    'attendance_records',
    queryset=AttendanceRecord.objects.select_related('player').order_by(
        'player__first_name',
        'player__last_name',
        'player__username',
    ),
)

DEFAULT_PROFILE_REQUIREMENTS = {
    User.Role.PLAYER: [
        ('full_name', 'Full name'),
        ('email', 'Email address'),
        ('phone', 'Phone number'),
        ('address', 'Address'),
        ('emergency_contact', 'Emergency contact'),
        ('medical_forms', 'Medical forms'),
    ],
    User.Role.COACH: [
        ('full_name', 'Full name'),
        ('email', 'Email address'),
        ('phone', 'Phone number'),
        ('address', 'Primary location'),
        ('assigned_teams', 'Assigned teams'),
    ],
}

DEFAULT_ADMIN_CREATED_PASSWORD = 'password123'
DUPLICATE_CLUB_NAME_MESSAGE = 'A club with this name already exists. Please choose a different club name.'


def error_code_for_status(status):
    mapping = {
        400: 'bad_request',
        401: 'unauthorized',
        403: 'forbidden',
        404: 'not_found',
        405: 'method_not_allowed',
        409: 'conflict',
        429: 'rate_limited',
        422: 'validation_error',
        500: 'server_error',
    }
    return mapping.get(status, 'error')


def json_error(message, status=400, code=None):
    return JsonResponse(
        {
            'detail': message,
            'code': code or error_code_for_status(status),
        },
        status=status,
    )


def parse_json(request):
    if not request.body:
        return {}
    try:
        payload = json.loads(request.body.decode('utf-8'))
    except json.JSONDecodeError as exc:
        raise ApiException(
            'Request body must be valid JSON.',
            status=400,
            code='invalid_json',
        ) from exc

    if not isinstance(payload, dict):
        raise ApiException(
            'Request body must be a JSON object.',
            status=400,
            code='invalid_payload',
        )

    return payload


def client_ip(request):
    forwarded = request.headers.get('X-Forwarded-For', '')
    if forwarded:
        return forwarded.split(',', 1)[0].strip()
    return request.META.get('REMOTE_ADDR', 'unknown')


def login_rate_limit_key(request):
    email = ''
    if request.body:
        try:
            payload = json.loads(request.body.decode('utf-8'))
            email = str(payload.get('email', '')).strip().lower()
        except (json.JSONDecodeError, UnicodeDecodeError, AttributeError):
            email = ''
    return f'{client_ip(request)}:{email or "unknown"}'


def authenticated_rate_limit_key(request):
    user = getattr(request, 'api_user', None)
    user_key = user.id if user else 'anonymous'
    return f'{client_ip(request)}:{user_key}'


def rate_limit(bucket, *, limit, window_seconds, key_func):
    def decorator(view_func):
        @wraps(view_func)
        def wrapped(request, *args, **kwargs):
            cache_key = f'rate-limit:{bucket}:{key_func(request)}'
            added = cache.add(cache_key, 1, timeout=window_seconds)
            if not added:
                try:
                    count = cache.incr(cache_key)
                except ValueError:
                    cache.set(cache_key, 1, timeout=window_seconds)
                    count = 1
                if count > limit:
                    return JsonResponse(
                        {
                            'detail': 'Too many requests. Please try again later.',
                            'code': 'rate_limited',
                            'retry_after_seconds': window_seconds,
                        },
                        status=429,
                    )
            return view_func(request, *args, **kwargs)

        return wrapped

    return decorator


def get_team_display_name(team):
    if team.age_group:
        return f'{team.name} ({team.age_group})'
    return team.name


def serialize_user(user):
    return {
        'id': user.id,
        'username': user.username,
        'email': user.email,
        'first_name': user.first_name,
        'last_name': user.last_name,
        'display_name': user.get_full_name() or user.username,
        'role': user.role,
        'position': user.position,
        'position_label': user.get_position_display() if user.position else '',
        'jersey_number': user.jersey_number,
        'phone': user.phone,
        'address': user.address,
        'is_active': user.is_active,
        'club': {
            'id': user.club_id,
            'name': user.club.name,
        }
        if user.club_id
        else None,
    }


def serialize_team(team):
    return {
        'id': team.id,
        'name': team.name,
        'age_group': team.age_group,
        'display_name': get_team_display_name(team),
        'player_count': getattr(team, 'player_count', 0),
        'coach_count': getattr(team, 'coach_count', 0),
    }


def serialize_emergency_contact(contact):
    if not contact:
        return None

    return {
        'name': contact.name,
        'relationship': contact.relationship,
        'phone': contact.phone,
        'alternate_phone': contact.alternate_phone,
        'notes': contact.notes,
    }


def serialize_required_field(requirement):
    return {
        'id': requirement.id,
        'role': requirement.role,
        'key': requirement.key,
        'label': requirement.label,
        'required': requirement.required,
    }


def bootstrap_profile_requirements(club):
    for role, requirements in DEFAULT_PROFILE_REQUIREMENTS.items():
        for key, label in requirements:
            ProfileFieldRequirement.objects.update_or_create(
                club=club,
                role=role,
                key=key,
                defaults={'label': label, 'required': True},
            )


def serialize_registration_summary(registration):
    if not registration:
        return None

    return {
        'id': registration.id,
        'status': registration.status,
        'completed_documents': registration.completed_documents,
        'total_documents': registration.total_documents,
        'notes': registration.notes,
        'updated_at': registration.updated_at.isoformat(),
    }


def serialize_session_response(
    rsvp,
    *,
    include_contact_details=False,
    attendance_status=None,
    attendance_recorded_at=None,
):
    payload = {
        'player_id': rsvp.player_id,
        'player_name': rsvp.player.get_full_name() or rsvp.player.username,
        'status': rsvp.status,
        'attendance_status': attendance_status,
        'attendance_recorded_at': attendance_recorded_at,
    }

    if include_contact_details:
        payload['player_phone'] = rsvp.player.phone
        payload['emergency_contact'] = serialize_emergency_contact(
            getattr(rsvp.player, 'emergency_contact', None)
        )

    return payload


def serialize_team_coach(assignment):
    coach = assignment.user
    return {
        'id': coach.id,
        'display_name': coach.get_full_name() or coach.username,
        'email': coach.email,
        'phone': coach.phone,
    }


def player_attendance_stats(team, player_ids):
    if not player_ids:
        return {}

    rows = (
        AttendanceRecord.objects.filter(session__team=team, player_id__in=player_ids)
        .values('player_id')
        .annotate(
            total_recorded=Count('id'),
            present=Count('id', filter=Q(status=AttendanceRecord.Status.PRESENT)),
            late=Count('id', filter=Q(status=AttendanceRecord.Status.LATE)),
            absent=Count('id', filter=Q(status=AttendanceRecord.Status.ABSENT)),
        )
    )

    stats = {}
    for row in rows:
        total_recorded = row['total_recorded']
        attended = row['present'] + row['late']
        stats[row['player_id']] = {
            'total_recorded': total_recorded,
            'present': row['present'],
            'late': row['late'],
            'absent': row['absent'],
            'attendance_rate': attended / total_recorded if total_recorded else None,
        }

    return stats


def empty_player_attendance_stats():
    return {
        'total_recorded': 0,
        'present': 0,
        'late': 0,
        'absent': 0,
        'attendance_rate': None,
    }


GAME_STAT_FIELDS = [
    'kills',
    'assists',
    'aces',
    'blocks',
    'digs',
    'service_errors',
    'attack_errors',
    'reception_errors',
]


def player_game_stat_totals(team, player_ids):
    if not player_ids:
        return {}

    annotations = {
        field: Sum(field, default=0)
        for field in GAME_STAT_FIELDS
    }
    rows = (
        PlayerGameStat.objects.filter(team=team, player_id__in=player_ids)
        .values('player_id')
        .annotate(matches_recorded=Count('session', distinct=True), **annotations)
    )

    return {
        row['player_id']: {
            **{field: row[field] or 0 for field in GAME_STAT_FIELDS},
            'matches_recorded': row['matches_recorded'],
        }
        for row in rows
    }


def empty_player_game_stats():
    return {
        **{field: 0 for field in GAME_STAT_FIELDS},
        'matches_recorded': 0,
    }


def serialize_stat_session(session):
    opponent = f' vs {session.opponent}' if session.opponent else ''
    local_scheduled_at = timezone.localtime(session.scheduled_at)
    return {
        'id': session.id,
        'title': session.title,
        'session_type': session.session_type,
        'scheduled_at': session.scheduled_at.isoformat(),
        'opponent': session.opponent,
        'display_label': f'{session.title}{opponent} · {local_scheduled_at.strftime("%b")} {local_scheduled_at.day}',
    }


def serialize_player_game_stat(stat_line):
    return {
        'id': stat_line.id,
        'session_id': stat_line.session_id,
        'player_id': stat_line.player_id,
        **{field: getattr(stat_line, field) for field in GAME_STAT_FIELDS},
        'notes': stat_line.notes,
        'updated_at': stat_line.updated_at.isoformat(),
    }


def serialize_team_player(assignment, registration=None, attendance_stats=None, game_stats=None):
    player = assignment.user
    return {
        'id': player.id,
        'display_name': player.get_full_name() or player.username,
        'email': player.email,
        'position': player.position,
        'position_label': player.get_position_display() if player.position else '',
        'jersey_number': player.jersey_number,
        'phone': player.phone,
        'address': player.address,
        'registration': serialize_registration_summary(registration),
        'emergency_contact': serialize_emergency_contact(getattr(player, 'emergency_contact', None)),
        'stats': attendance_stats or empty_player_attendance_stats(),
        'game_stats': game_stats or empty_player_game_stats(),
    }


def serialize_available_team_player(registration):
    player = registration.player
    return {
        'id': player.id,
        'display_name': player.get_full_name() or player.username,
        'email': player.email,
        'position': player.position,
        'position_label': player.get_position_display() if player.position else '',
        'jersey_number': player.jersey_number,
        'registration': serialize_registration_summary(registration),
    }


def serialize_session(session, *, user=None):
    player_rsvp = None
    player_attendance_status = None
    responses = []
    session_rsvps = list(session.rsvps.all())
    attendance_by_player_id = {
        record.player_id: record for record in session.attendance_records.all()
    }

    if user and user.role == User.Role.PLAYER:
        player_rsvp = next(
            (rsvp.status for rsvp in session_rsvps if rsvp.player_id == user.id),
            None,
        )
        player_attendance = attendance_by_player_id.get(user.id)
        player_attendance_status = player_attendance.status if player_attendance else None

    if user and user.role in [User.Role.COACH, User.Role.ADMIN]:
        responses = [
            serialize_session_response(
                rsvp,
                include_contact_details=True,
                attendance_status=attendance_by_player_id.get(rsvp.player_id).status
                if attendance_by_player_id.get(rsvp.player_id)
                else None,
                attendance_recorded_at=attendance_by_player_id.get(rsvp.player_id).recorded_at.isoformat()
                if attendance_by_player_id.get(rsvp.player_id)
                else None,
            )
            for rsvp in session_rsvps
        ]

    response_summary = {
        'yes': sum(1 for rsvp in session_rsvps if rsvp.status == RSVP.Status.YES),
        'late': sum(1 for rsvp in session_rsvps if rsvp.status == RSVP.Status.LATE),
        'no': sum(1 for rsvp in session_rsvps if rsvp.status == RSVP.Status.NO),
        'pending': sum(1 for rsvp in session_rsvps if rsvp.status == RSVP.Status.PENDING),
    }
    attendance_summary = {
        'present': sum(
            1
            for record in attendance_by_player_id.values()
            if record.status == AttendanceRecord.Status.PRESENT
        ),
        'late': sum(
            1
            for record in attendance_by_player_id.values()
            if record.status == AttendanceRecord.Status.LATE
        ),
        'absent': sum(
            1
            for record in attendance_by_player_id.values()
            if record.status == AttendanceRecord.Status.ABSENT
        ),
        'unrecorded': max(0, len(session_rsvps) - len(attendance_by_player_id)),
    }

    return {
        'id': session.id,
        'title': session.title,
        'team': serialize_team(session.team),
        'session_type': session.session_type,
        'scheduled_at': session.scheduled_at.isoformat(),
        'duration_minutes': session.duration_minutes,
        'location': session.location,
        'opponent': session.opponent,
        'description': session.description,
        'player_rsvp_status': player_rsvp,
        'player_attendance_status': player_attendance_status,
        'response_summary': response_summary,
        'attendance_summary': attendance_summary,
        'responses': responses,
    }


def serialize_registration(registration):
    return {
        'id': registration.id,
        'player': {
            'id': registration.player_id,
            'name': registration.player.get_full_name() or registration.player.username,
            'email': registration.player.email,
        },
        'team': serialize_team(registration.team),
        'status': registration.status,
        'completed_documents': registration.completed_documents,
        'total_documents': registration.total_documents,
        'notes': registration.notes,
        'updated_at': registration.updated_at.isoformat(),
    }


def serialize_announcement(announcement):
    target_teams = list(announcement.target_teams.all())
    if not target_teams and announcement.team:
        target_teams = [announcement.team]
    target_coaches = list(announcement.target_coaches.all())
    target_players = list(announcement.target_players.all())
    is_session_update = (
        announcement.title.strip().lower() == 'session updated'
        and announcement.target_audience == Announcement.TargetAudience.TEAMS
        and bool(target_teams)
    )

    return {
        'id': announcement.id,
        'title': announcement.title,
        'content': announcement.content,
        'priority': announcement.priority,
        'is_pinned': announcement.is_pinned,
        'is_session_update': is_session_update,
        'target_audience': announcement.target_audience,
        'audience_label': announcement_audience_label(announcement),
        'target_teams': [serialize_team(team) for team in target_teams],
        'target_coaches': [
            {
                'id': coach.id,
                'name': coach.get_full_name() or coach.username,
                'email': coach.email,
            }
            for coach in target_coaches
        ],
        'target_players': [
            {
                'id': player.id,
                'name': player.get_full_name() or player.username,
                'email': player.email,
            }
            for player in target_players
        ],
        'created_at': announcement.created_at.isoformat(),
        'team': serialize_team(target_teams[0]) if target_teams else None,
        'author': {
            'id': announcement.created_by_id,
            'name': (
                announcement.created_by.get_full_name() or announcement.created_by.username
                if announcement.created_by
                else 'Club Staff'
            ),
        },
    }


def serialize_registrations_payload(registrations):
    summary = registrations.aggregate(
        complete=Count('id', filter=Q(status=Registration.Status.COMPLETE)),
        incomplete=Count('id', filter=Q(status=Registration.Status.INCOMPLETE)),
        pending=Count('id', filter=Q(status=Registration.Status.PENDING)),
    )

    return {
        'summary': {
            'tracked_players': registrations.count(),
            'complete': summary['complete'],
            'incomplete': summary['incomplete'],
            'pending': summary['pending'],
        },
        'results': [serialize_registration(registration) for registration in registrations],
    }


def serialize_attendance_record(record):
    return {
        'id': record.id,
        'status': record.status,
        'recorded_at': record.recorded_at.isoformat(),
        'session': {
            'id': record.session_id,
            'title': record.session.title,
            'scheduled_at': record.session.scheduled_at.isoformat(),
            'team': serialize_team(record.session.team),
            'location': record.session.location,
        },
    }


def serialize_admin_audit_log(entry):
    actor = entry.actor
    return {
        'id': entry.id,
        'action': entry.action,
        'target_type': entry.target_type,
        'target_id': entry.target_id,
        'target_label': entry.target_label,
        'metadata': entry.metadata,
        'created_at': entry.created_at.isoformat(),
        'actor': {
            'id': actor.id if actor else None,
            'name': actor.get_full_name() or actor.username if actor else 'Unknown admin',
            'email': actor.email if actor else '',
        },
    }


FORMATION_SLOT_TEMPLATES = {
    TeamFormation.FormationType.FIVE_ONE: {
        1: {'label': 'Setter', 'x': 50, 'y': 73},
        2: {'label': 'Opposite', 'x': 78, 'y': 72},
        3: {'label': 'Outside', 'x': 22, 'y': 70},
        4: {'label': 'Middle', 'x': 50, 'y': 34},
        5: {'label': 'Libero', 'x': 22, 'y': 38},
        6: {'label': 'Outside', 'x': 78, 'y': 36},
    },
    TeamFormation.FormationType.SIX_TWO: {
        1: {'label': 'Setter', 'x': 35, 'y': 73},
        2: {'label': 'Setter/Opposite', 'x': 66, 'y': 72},
        3: {'label': 'Outside', 'x': 18, 'y': 40},
        4: {'label': 'Middle', 'x': 50, 'y': 32},
        5: {'label': 'Libero', 'x': 50, 'y': 78},
        6: {'label': 'Right Side', 'x': 82, 'y': 40},
    },
    TeamFormation.FormationType.FOUR_TWO: {
        1: {'label': 'Setter', 'x': 25, 'y': 70},
        2: {'label': 'Setter', 'x': 75, 'y': 38},
        3: {'label': 'Outside', 'x': 20, 'y': 36},
        4: {'label': 'Middle', 'x': 50, 'y': 34},
        5: {'label': 'Outside', 'x': 80, 'y': 72},
        6: {'label': 'Defender', 'x': 50, 'y': 76},
    },
    TeamFormation.FormationType.CUSTOM: {
        1: {'label': 'Slot 1', 'x': 22, 'y': 70},
        2: {'label': 'Slot 2', 'x': 50, 'y': 72},
        3: {'label': 'Slot 3', 'x': 78, 'y': 70},
        4: {'label': 'Slot 4', 'x': 22, 'y': 36},
        5: {'label': 'Slot 5', 'x': 50, 'y': 34},
        6: {'label': 'Slot 6', 'x': 78, 'y': 36},
    },
}


def default_slot_template(formation_type, slot):
    template = FORMATION_SLOT_TEMPLATES.get(formation_type, FORMATION_SLOT_TEMPLATES[TeamFormation.FormationType.FIVE_ONE])
    return template.get(slot, FORMATION_SLOT_TEMPLATES[TeamFormation.FormationType.CUSTOM][slot])


def serialize_formation_player(player):
    return {
        'id': player.id,
        'display_name': player.get_full_name() or player.username,
        'email': player.email,
        'position': player.position,
        'position_label': player.get_position_display() if player.position else '',
        'jersey_number': getattr(player, 'jersey_number', '') or '',
    }


def team_formation_roster(team):
    assignments = (
        TeamAssignment.objects.select_related('user')
        .filter(
            team=team,
            role=TeamAssignment.AssignmentRole.PLAYER,
            active=True,
            user__club=team.club,
            user__is_active=True,
        )
        .order_by('user__first_name', 'user__last_name', 'user__username')
    )
    return [serialize_formation_player(assignment.user) for assignment in assignments]


def serialize_team_formation(formation, *, viewer):
    if not formation:
        return None

    coach = formation.published_by or formation.updated_by or formation.created_by
    return {
        'id': formation.id,
        'status': formation.status,
        'formation_type': formation.formation_type,
        'created_at': formation.created_at.isoformat(),
        'updated_at': formation.updated_at.isoformat(),
        'published_at': formation.published_at.isoformat() if formation.published_at else None,
        'coach': {
            'id': coach.id,
            'name': coach.get_full_name() or coach.username,
            'email': coach.email,
        }
        if coach
        else None,
        'slots': [
            {
                'slot': slot.slot,
                'label': slot.label,
                'x': slot.x,
                'y': slot.y,
                'note': slot.note
                if viewer.role in [User.Role.COACH, User.Role.ADMIN] or viewer.id == slot.player_id
                else '',
                'has_note': bool(slot.note),
                'player': serialize_formation_player(slot.player),
            }
            for slot in formation.slots.all()
        ],
    }


def validate_formation_payload(payload, team):
    formation_type = payload.get('formation_type', TeamFormation.FormationType.FIVE_ONE)
    if formation_type not in TeamFormation.FormationType.values:
        return None, None, json_error('A valid formation type is required.')

    raw_slots = payload.get('slots', [])
    if raw_slots is None:
        raw_slots = []
    if not isinstance(raw_slots, list):
        return None, None, json_error('slots must be a list.')
    if len(raw_slots) > 6:
        return None, None, json_error('A formation can only include six on-court players.')

    player_ids = list(
        TeamAssignment.objects.filter(
            team=team,
            role=TeamAssignment.AssignmentRole.PLAYER,
            active=True,
            user__club=team.club,
            user__is_active=True,
        ).values_list('user_id', flat=True)
    )
    allowed_player_ids = set(player_ids)
    players_by_id = {
        player.id: player
        for player in User.objects.filter(id__in=player_ids, club=team.club, role=User.Role.PLAYER)
    }

    used_slots = set()
    used_players = set()
    slots = []
    for item in raw_slots:
        if not isinstance(item, dict):
            return None, None, json_error('Each slot must be an object.')
        try:
            slot_number = int(item.get('slot'))
            player_id = int(item.get('player_id'))
        except (TypeError, ValueError):
            return None, None, json_error('Each slot requires a valid slot and player id.')

        if slot_number < 1 or slot_number > 6:
            return None, None, json_error('Slot must be between 1 and 6.')
        if slot_number in used_slots:
            return None, None, json_error('Each slot can only be used once.')
        if player_id in used_players:
            return None, None, json_error('Each player can only be placed once.')
        if player_id not in allowed_player_ids:
            return None, None, json_error('One or more players are not active members of this team.', status=403)

        defaults = default_slot_template(formation_type, slot_number)
        label = str(item.get('label') or defaults['label']).strip()[:40]
        note = str(item.get('note') or '').strip()[:1000]
        try:
            x = int(item.get('x', defaults['x']))
            y = int(item.get('y', defaults['y']))
        except (TypeError, ValueError):
            return None, None, json_error('Slot coordinates must be whole numbers.')

        used_slots.add(slot_number)
        used_players.add(player_id)
        slots.append(
            {
                'slot': slot_number,
                'player': players_by_id[player_id],
                'label': label,
                'x': min(95, max(5, x)),
                'y': min(95, max(5, y)),
                'note': note,
            }
        )

    return formation_type, slots, None


def save_team_formation(team, user, status, formation_type, slots):
    formation, created = TeamFormation.objects.get_or_create(
        team=team,
        status=status,
        defaults={
            'club': team.club,
            'formation_type': formation_type,
            'created_by': user,
            'updated_by': user,
        },
    )
    formation.club = team.club
    formation.formation_type = formation_type
    formation.updated_by = user
    if created:
        formation.created_by = user
    update_fields = ['club', 'formation_type', 'updated_by', 'updated_at']
    if status == TeamFormation.Status.PUBLISHED:
        formation.published_by = user
        formation.published_at = timezone.now()
        update_fields.extend(['published_by', 'published_at'])
    formation.save(update_fields=update_fields)

    formation.slots.all().delete()
    TeamFormationSlot.objects.bulk_create(
        [
            TeamFormationSlot(
                formation=formation,
                player=slot['player'],
                slot=slot['slot'],
                label=slot['label'],
                x=slot['x'],
                y=slot['y'],
                note=slot['note'],
            )
            for slot in slots
        ]
    )
    return (
        TeamFormation.objects.select_related('team', 'created_by', 'updated_by', 'published_by')
        .prefetch_related('slots__player')
        .get(pk=formation.pk)
    )


def formation_slots_from_existing(formation):
    return [
        {
            'slot': slot.slot,
            'player': slot.player,
            'label': slot.label,
            'x': slot.x,
            'y': slot.y,
            'note': slot.note,
        }
        for slot in formation.slots.select_related('player').all()
    ]


def create_formation_publish_announcement(formation, user):
    coach_name = user.get_full_name() or user.username
    team_name = get_team_display_name(formation.team)
    announcement = Announcement.objects.create(
        team=formation.team,
        target_audience=Announcement.TargetAudience.TEAMS,
        title='New team formation published',
        content=f'Coach {coach_name} published a new team formation for {team_name}. Please review it before the next session.',
        priority=Announcement.Priority.IMPORTANT,
        created_by=user,
    )
    announcement.target_teams.set([formation.team])
    return announcement


def create_formation_note_announcement(formation, player, user):
    coach_name = user.get_full_name() or user.username
    announcement = Announcement.objects.create(
        target_audience=Announcement.TargetAudience.PLAYERS,
        title='Formation note added',
        content=f'Coach {coach_name} added a note for you in the latest team formation.',
        priority=Announcement.Priority.IMPORTANT,
        created_by=user,
    )
    announcement.target_players.set([player])
    return announcement


def audit_target_label(target):
    if not target:
        return ''
    if isinstance(target, User):
        return target.get_full_name() or target.username
    if isinstance(target, Registration):
        return f'{target.player} registration for {target.team}'
    if isinstance(target, TeamFormation):
        return f'{target.team} {target.status} formation'
    return str(target)


def record_admin_action(user, action, *, target=None, metadata=None):
    if not user or user.role != User.Role.ADMIN:
        return None

    return AdminAuditLog.objects.create(
        club=user.club,
        actor=user,
        action=action,
        target_type=target.__class__.__name__ if target else '',
        target_id=target.pk if target else None,
        target_label=audit_target_label(target),
        metadata=metadata or {},
    )


def split_full_name(full_name):
    parts = [part for part in full_name.split() if part]
    if not parts:
        return '', ''
    if len(parts) == 1:
        return parts[0], ''
    return parts[0], ' '.join(parts[1:])


def normalize_player_position(value):
    return str(value or '').strip().lower()


def normalize_jersey_number(value):
    jersey_number = str(value or '').strip()
    if not jersey_number:
        return '', None
    if not re.fullmatch(r'\d{1,3}', jersey_number):
        return None, json_error('Jersey number must be 1 to 3 digits.', status=400)
    return jersey_number, None


def _slug_token(value):
    normalized = slugify(value or '').replace('-', '')
    return normalized or 'club'


def generate_unique_club_email(full_name, club):
    first_name, last_name = split_full_name(full_name)
    name_parts = [_slug_token(first_name)]
    if last_name:
        name_parts.append(_slug_token(last_name))

    local_part = '.'.join(part for part in name_parts if part) or 'user'
    local_part = re.sub(r'[^a-z0-9.]+', '', local_part.lower()) or 'user'
    domain = f'{_slug_token(club.name)}.com'

    candidate = f'{local_part}@{domain}'
    suffix = 2
    while User.objects.filter(email__iexact=candidate).exists():
        candidate = f'{local_part}{suffix}@{domain}'
        suffix += 1

    return candidate


def parse_scheduled_at(value):
    scheduled_at = parse_datetime(value or '')
    if not scheduled_at:
        return None
    if timezone.is_naive(scheduled_at):
        scheduled_at = timezone.make_aware(scheduled_at, timezone.get_current_timezone())
    return scheduled_at


def session_end_at(scheduled_at, duration_minutes):
    return scheduled_at + timedelta(minutes=duration_minutes)


def validate_session_time(scheduled_at):
    if scheduled_at < timezone.now():
        return json_error(
            'Session time cannot be in the past.',
            status=400,
            code='session_in_past',
        )
    return None


def team_coach_ids(team):
    return set(
        TeamAssignment.objects.filter(
            team=team,
            role=TeamAssignment.AssignmentRole.COACH,
            active=True,
            user__club=team.club,
        ).values_list('user_id', flat=True)
    )


def find_session_conflict(team, scheduled_at, duration_minutes, location='', exclude_session_id=None):
    candidate_end = session_end_at(scheduled_at, duration_minutes)
    candidate_coach_ids = team_coach_ids(team)
    normalized_location = location.strip().lower()

    sessions = Session.objects.select_related('team').filter(
        team__club=team.club,
        scheduled_at__lt=candidate_end,
    )
    if exclude_session_id:
        sessions = sessions.exclude(pk=exclude_session_id)

    for existing in sessions:
        existing_end = session_end_at(existing.scheduled_at, existing.duration_minutes)
        if existing_end <= scheduled_at:
            continue

        reasons = []
        if existing.team_id == team.id:
            reasons.append('team')
        if normalized_location and existing.location.strip().lower() == normalized_location:
            reasons.append('location')
        if candidate_coach_ids and candidate_coach_ids.intersection(team_coach_ids(existing.team)):
            reasons.append('coach')

        if reasons:
            return {
                'session_id': existing.id,
                'title': existing.title,
                'scheduled_at': existing.scheduled_at.isoformat(),
                'reasons': reasons,
            }

    return None


def validate_session_conflict(team, scheduled_at, duration_minutes, location='', exclude_session_id=None):
    conflict = find_session_conflict(
        team,
        scheduled_at,
        duration_minutes,
        location=location,
        exclude_session_id=exclude_session_id,
    )
    if not conflict:
        return None

    reason_messages = {
        'team': 'this team already has a session during this time',
        'coach': 'this coach already has another session during this time',
        'location': 'this location is already booked during this time',
    }
    matched_reasons = [reason_messages[reason] for reason in conflict['reasons'] if reason in reason_messages]
    detail = 'Scheduling conflict: ' + '; '.join(matched_reasons) + '.'

    return JsonResponse(
        {
            'detail': detail,
            'code': 'scheduling_conflict',
            'conflict': conflict,
        },
        status=409,
    )


def create_session_announcement(session, user, *, changed_fields=None):
    team_name = get_team_display_name(session.team)
    when = timezone.localtime(session.scheduled_at).strftime('%A, %B %d at %I:%M %p')
    if changed_fields:
        title = 'Session updated'
        changed_labels = ', '.join(changed_fields)
        content = (
            f'The session for {team_name} has been updated. '
            f'Changed details: {changed_labels}. '
            f'Please review the latest schedule for {when} at {session.location}.'
        )
    else:
        title = 'New session scheduled'
        content = (
            f'A new session for {team_name} has been scheduled on {when} '
            f'at {session.location}.'
        )

    announcement = Announcement.objects.create(
        team=session.team,
        target_audience=Announcement.TargetAudience.TEAMS,
        title=title,
        content=content,
        priority=Announcement.Priority.IMPORTANT,
        created_by=user,
    )
    announcement.target_teams.set([session.team])
    return announcement


def admin_club_announcements(user):
    return (
        Announcement.objects.select_related('team', 'created_by')
        .prefetch_related('target_teams', 'target_coaches', 'target_players')
        .filter(
            Q(created_by__club=user.club)
            | Q(team__club=user.club)
            | Q(target_teams__club=user.club)
            | Q(target_coaches__club=user.club)
            | Q(target_players__club=user.club)
        )
        .distinct()
    )


def normalize_phone_number(value):
    return re.sub(r'\D+', '', str(value or '').strip())


def get_token_user(request):
    header = request.headers.get('Authorization', '')
    if not header.startswith('Bearer '):
        return None

    key = header.split(' ', 1)[1].strip()
    token = AuthToken.objects.select_related('user').filter(key=key).first()
    if not token:
        return None

    if not token.user.is_active:
        token.delete()
        return None

    token.save(update_fields=['last_used_at'])
    return token.user


def require_roles(*roles):
    def decorator(view_func):
        @wraps(view_func)
        def wrapped(request, *args, **kwargs):
            user = get_token_user(request)
            if not user:
                return json_error('Authentication credentials were not provided.', status=401)

            if roles and user.role not in roles:
                return json_error('You do not have permission to perform this action.', status=403)

            request.api_user = user
            return view_func(request, *args, **kwargs)

        return wrapped

    return decorator


def require_methods(*allowed_methods):
    def decorator(view_func):
        @wraps(view_func)
        def wrapped(request, *args, **kwargs):
            if request.method not in allowed_methods:
                return json_error('Method not allowed.', status=405)
            return view_func(request, *args, **kwargs)

        return wrapped

    return decorator


def team_ids_for_user(user, assignment_role=None):
    assignments = TeamAssignment.objects.filter(user=user, active=True)
    if assignment_role:
        assignments = assignments.filter(role=assignment_role)
    return list(assignments.values_list('team_id', flat=True))


def user_has_team_access(user, team, assignment_role=None):
    if not user.club_id or team.club_id != user.club_id:
        return False

    if user.role == User.Role.ADMIN:
        return True

    query = TeamAssignment.objects.filter(user=user, team=team, active=True)
    if assignment_role:
        query = query.filter(role=assignment_role)
    return query.exists()


def deactivate_user_membership(user):
    player_team_ids = list(
        TeamAssignment.objects.filter(
            user=user,
            role=TeamAssignment.AssignmentRole.PLAYER,
            active=True,
        ).values_list('team_id', flat=True)
    )

    TeamAssignment.objects.filter(user=user, active=True).update(active=False)

    if player_team_ids:
        RSVP.objects.filter(
            player=user,
            session__team_id__in=player_team_ids,
            session__scheduled_at__gte=timezone.now(),
        ).delete()

    AuthToken.objects.filter(user=user).delete()


def sync_player_team_assignment(user, team=None):
    active_assignments = list(
        TeamAssignment.objects.filter(
            user=user,
            role=TeamAssignment.AssignmentRole.PLAYER,
            active=True,
        )
    )
    assignment_to_keep = None
    removed_team_ids = []

    for assignment in active_assignments:
        if team is not None and assignment.team_id == team.id:
            assignment_to_keep = assignment
            continue

        assignment.active = False
        assignment.save(update_fields=['active'])
        removed_team_ids.append(assignment.team_id)

    if removed_team_ids:
        RSVP.objects.filter(
            player=user,
            session__team_id__in=removed_team_ids,
            session__scheduled_at__gte=timezone.now(),
        ).delete()

    if team is None:
        return None

    if assignment_to_keep is None:
        assignment_to_keep, created = TeamAssignment.objects.get_or_create(
            user=user,
            team=team,
            role=TeamAssignment.AssignmentRole.PLAYER,
            defaults={'active': True},
        )
        if not created and not assignment_to_keep.active:
            assignment_to_keep.active = True
            assignment_to_keep.save(update_fields=['active'])

    future_sessions = Session.objects.filter(team=team, scheduled_at__gte=timezone.now())
    for session in future_sessions:
        RSVP.objects.get_or_create(
            session=session,
            player=user,
            defaults={'status': RSVP.Status.PENDING},
        )

    return assignment_to_keep


@require_methods('GET')
def health_check(request):
    return JsonResponse({'status': 'ok'})


@csrf_exempt
@require_methods('POST')
def signup_view(request):
    payload = parse_json(request)
    club_name = payload.get('club_name', '').strip()
    full_name = payload.get('full_name', '').strip()
    email = payload.get('email', '').strip().lower()
    password = payload.get('password', '')

    if not club_name or not full_name or not email or not password:
        return json_error('Club name, full name, email, and password are required.')

    if User.objects.filter(email__iexact=email).exists():
        return json_error('That email address is already in use.', status=400)
    if Club.objects.filter(name__iexact=club_name).exists():
        return json_error(DUPLICATE_CLUB_NAME_MESSAGE, status=400)

    first_name, last_name = split_full_name(full_name)
    club = Club(name=club_name)
    user = User(
        username=email,
        email=email,
        first_name=first_name,
        last_name=last_name,
        role=User.Role.ADMIN,
        club=club,
    )

    try:
        validate_password(password, user=user)
    except ValidationError as exc:
        return json_error(exc.messages[0], status=400)

    user.set_password(password)
    try:
        with transaction.atomic():
            club.save()
            user.save()
            bootstrap_profile_requirements(club)
            token = AuthToken.objects.create(user=user)
    except IntegrityError:
        if Club.objects.filter(name__iexact=club_name).exists():
            return json_error(DUPLICATE_CLUB_NAME_MESSAGE, status=400)
        if User.objects.filter(email__iexact=email).exists():
            return json_error('That email address is already in use.', status=400)
        return json_error('Unable to create your account. Please try again.', status=400)

    return JsonResponse({'token': token.key, 'user': serialize_user(user)}, status=201)


@csrf_exempt
@require_methods('POST')
@rate_limit('login', limit=5, window_seconds=300, key_func=login_rate_limit_key)
def login_view(request):
    payload = parse_json(request)
    email = payload.get('email', '').strip().lower()
    password = payload.get('password', '')

    if not email or not password:
        return json_error('Email and password are required.')

    user = User.objects.filter(email__iexact=email).first()
    if not user:
        return json_error('Invalid email or password.', status=401)

    authenticated_user = authenticate(request, username=user.username, password=password)
    if not authenticated_user:
        return json_error('Invalid email or password.', status=401)

    AuthToken.objects.filter(user=user).delete()
    token = AuthToken.objects.create(user=user)

    return JsonResponse({'token': token.key, 'user': serialize_user(user)})


@csrf_exempt
@require_methods('POST')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def logout_view(request):
    AuthToken.objects.filter(user=request.api_user).delete()
    return JsonResponse({'detail': 'Logged out successfully.'})


@csrf_exempt
@require_methods('POST')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def change_password_view(request):
    user = request.api_user
    payload = parse_json(request)
    current_password = payload.get('current_password', '')
    new_password = payload.get('new_password', '')

    if not current_password or not new_password:
        return json_error('Current password and new password are required.')

    if not user.check_password(current_password):
        return json_error('Current password is incorrect.', status=400)

    if current_password == new_password:
        return json_error('New password must be different from the current password.', status=400)

    try:
        validate_password(new_password, user=user)
    except ValidationError as exc:
        return json_error(exc.messages[0], status=400)

    with transaction.atomic():
        user.set_password(new_password)
        user.save(update_fields=['password'])
        AuthToken.objects.filter(user=user).delete()
        token = AuthToken.objects.create(user=user)

    return JsonResponse(
        {
            'detail': 'Password updated successfully.',
            'token': token.key,
            'user': serialize_user(user),
        }
    )


@require_methods('GET')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def me_view(request):
    user = request.api_user
    emergency_contact = getattr(user, 'emergency_contact', None)
    required_fields = ProfileFieldRequirement.objects.filter(
        club=user.club,
        role=user.role,
    ).order_by('label')

    return JsonResponse(
        {
            'user': serialize_user(user),
            'emergency_contact': serialize_emergency_contact(emergency_contact),
            'required_fields': [serialize_required_field(field) for field in required_fields],
        }
    )


@require_methods('GET')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def dashboard_summary_view(request):
    filters = {
        'start': request.GET.get('start'),
        'end': request.GET.get('end'),
        'team_id': request.GET.get('team_id'),
        'coach_id': request.GET.get('coach_id'),
        'location': request.GET.get('location'),
    }
    return JsonResponse(dashboard_summary(request.api_user, filters))


@csrf_exempt
@require_methods('POST')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
@rate_limit('assistant', limit=20, window_seconds=60, key_func=authenticated_rate_limit_key)
def assistant_query_view(request):
    payload = parse_json(request)
    question = payload.get('question', '')
    if not isinstance(question, str) or not question.strip():
        return json_error('A question is required.')

    filters = payload.get('filters', {})
    if filters is None:
        filters = {}
    if not isinstance(filters, dict):
        return json_error('filters must be an object.')

    return JsonResponse(
        assistant_response(
            request.api_user,
            question,
            explicit_intent=payload.get('intent'),
            filters=filters,
        )
    )


@require_methods('GET')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def teams_view(request):
    user = request.api_user

    if user.role == User.Role.ADMIN:
        teams = Team.objects.filter(club=user.club)
    else:
        team_ids = team_ids_for_user(user)
        teams = Team.objects.filter(club=user.club, id__in=team_ids)

    teams = teams.annotate(
        player_count=Count(
            'assignments',
            filter=Q(
                assignments__role=TeamAssignment.AssignmentRole.PLAYER,
                assignments__active=True,
            ),
            distinct=True,
        ),
        coach_count=Count(
            'assignments',
            filter=Q(
                assignments__role=TeamAssignment.AssignmentRole.COACH,
                assignments__active=True,
            ),
            distinct=True,
        ),
    ).order_by('name')

    return JsonResponse({'results': [serialize_team(team) for team in teams]})


@require_methods('GET')
@require_roles(User.Role.COACH, User.Role.ADMIN)
def team_detail_view(request, team_id):
    user = request.api_user
    team = get_object_or_404(
        Team.objects.annotate(
            player_count=Count(
                'assignments',
                filter=Q(
                    assignments__role=TeamAssignment.AssignmentRole.PLAYER,
                    assignments__active=True,
                ),
                distinct=True,
            ),
            coach_count=Count(
                'assignments',
                filter=Q(
                    assignments__role=TeamAssignment.AssignmentRole.COACH,
                    assignments__active=True,
                ),
                distinct=True,
            ),
        ),
        pk=team_id,
        club=user.club,
    )

    if not user_has_team_access(user, team, TeamAssignment.AssignmentRole.COACH):
        return json_error('You do not have access to this team.', status=403)

    coach_assignments = list(
        TeamAssignment.objects.select_related('user')
        .filter(
            team=team,
            role=TeamAssignment.AssignmentRole.COACH,
            active=True,
        )
        .order_by('user__first_name', 'user__last_name', 'user__username')
    )
    player_assignments = list(
        TeamAssignment.objects.select_related('user', 'user__emergency_contact')
        .filter(
            team=team,
            role=TeamAssignment.AssignmentRole.PLAYER,
            active=True,
        )
        .order_by('user__first_name', 'user__last_name', 'user__username')
    )
    player_ids = [assignment.user_id for assignment in player_assignments]
    registrations = Registration.objects.filter(team=team, player_id__in=player_ids)
    registrations_by_player_id = {
        registration.player_id: registration for registration in registrations
    }
    attendance_stats_by_player_id = player_attendance_stats(team, player_ids)
    game_stats_by_player_id = player_game_stat_totals(team, player_ids)
    stat_sessions = (
        Session.objects.filter(
            team=team,
            session_type__in=[Session.SessionType.MATCH, Session.SessionType.FRIENDLY],
        )
        .order_by('-scheduled_at')[:25]
    )

    available_players = []
    if user.role == User.Role.ADMIN:
        available_registrations = (
            Registration.objects.select_related('player')
            .filter(team=team, player__role=User.Role.PLAYER, player__is_active=True)
            .exclude(player_id__in=player_ids)
            .order_by('player__first_name', 'player__last_name', 'player__username')
        )
        available_players = [
            serialize_available_team_player(registration)
            for registration in available_registrations
        ]

    return JsonResponse(
        {
            'team': serialize_team(team),
            'coaches': [serialize_team_coach(assignment) for assignment in coach_assignments],
            'players': [
                serialize_team_player(
                    assignment,
                    registration=registrations_by_player_id.get(assignment.user_id),
                    attendance_stats=attendance_stats_by_player_id.get(assignment.user_id),
                    game_stats=game_stats_by_player_id.get(assignment.user_id),
                )
                for assignment in player_assignments
            ],
            'available_players': available_players,
            'stat_sessions': [serialize_stat_session(session) for session in stat_sessions],
        }
    )


def parse_non_negative_stat(value, field):
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return None, json_error(f'{field.replace("_", " ").title()} must be a whole number.')

    if parsed < 0:
        return None, json_error(f'{field.replace("_", " ").title()} cannot be negative.')
    return min(parsed, 999), None


@csrf_exempt
@require_methods('POST')
@require_roles(User.Role.COACH, User.Role.ADMIN)
def team_player_game_stats_view(request, team_id, player_id):
    user = request.api_user
    team = get_object_or_404(Team, pk=team_id, club=user.club)

    if not user_has_team_access(user, team, TeamAssignment.AssignmentRole.COACH):
        return json_error('You do not have access to record stats for this team.', status=403)

    player = get_object_or_404(User, pk=player_id, club=user.club, role=User.Role.PLAYER, is_active=True)
    if not TeamAssignment.objects.filter(
        team=team,
        user=player,
        role=TeamAssignment.AssignmentRole.PLAYER,
        active=True,
    ).exists():
        return json_error('This player is not active on this team.', status=403)

    payload = parse_json(request)
    session_id = payload.get('session_id')
    try:
        session_id = int(session_id)
    except (TypeError, ValueError):
        return json_error('A valid match or friendly session is required.')

    session = get_object_or_404(
        Session,
        pk=session_id,
        team=team,
        session_type__in=[Session.SessionType.MATCH, Session.SessionType.FRIENDLY],
    )

    defaults = {
        'club': team.club,
        'team': team,
        'recorded_by': user,
        'notes': str(payload.get('notes') or '').strip()[:1000],
    }
    for field in GAME_STAT_FIELDS:
        parsed, error_response = parse_non_negative_stat(payload.get(field, 0), field)
        if error_response:
            return error_response
        defaults[field] = parsed

    stat_line, _ = PlayerGameStat.objects.update_or_create(
        session=session,
        player=player,
        defaults=defaults,
    )
    totals = player_game_stat_totals(team, [player.id]).get(player.id, empty_player_game_stats())

    return JsonResponse(
        {
            'detail': 'Player game stats saved.',
            'stat_line': serialize_player_game_stat(stat_line),
            'game_stats': totals,
        }
    )


@csrf_exempt
@require_methods('GET', 'PUT')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def team_formation_detail_view(request, team_id):
    user = request.api_user
    team = get_object_or_404(Team, pk=team_id, club=user.club)

    if user.role == User.Role.COACH:
        if not user_has_team_access(user, team, TeamAssignment.AssignmentRole.COACH):
            return json_error('You do not have access to this team formation.', status=403)
    elif user.role == User.Role.PLAYER:
        if not user_has_team_access(user, team, TeamAssignment.AssignmentRole.PLAYER):
            return json_error('You can only view formations for your assigned teams.', status=403)

    if request.method == 'PUT':
        if user.role != User.Role.COACH:
            return json_error('Only assigned coaches can edit team formations.', status=403)

        payload = parse_json(request)
        formation_type, slots, error_response = validate_formation_payload(payload, team)
        if error_response:
            return error_response

        with transaction.atomic():
            draft = save_team_formation(team, user, TeamFormation.Status.DRAFT, formation_type, slots)

        return JsonResponse(
            {
                'detail': 'Formation draft saved.',
                'team': serialize_team(team),
                'draft': serialize_team_formation(draft, viewer=user),
            }
        )

    formations = {
        formation.status: formation
        for formation in TeamFormation.objects.select_related(
            'team',
            'created_by',
            'updated_by',
            'published_by',
        )
        .prefetch_related('slots__player')
        .filter(team=team)
    }
    draft = formations.get(TeamFormation.Status.DRAFT) if user.role == User.Role.COACH else None
    published = formations.get(TeamFormation.Status.PUBLISHED)

    return JsonResponse(
        {
            'team': serialize_team(team),
            'viewer_role': user.role,
            'can_edit': user.role == User.Role.COACH,
            'formation_types': [
                {'value': value, 'label': label}
                for value, label in TeamFormation.FormationType.choices
            ],
            'slot_templates': FORMATION_SLOT_TEMPLATES,
            'roster': team_formation_roster(team) if user.role == User.Role.COACH else [],
            'draft': serialize_team_formation(draft, viewer=user),
            'published': serialize_team_formation(published, viewer=user),
        }
    )


@csrf_exempt
@require_methods('POST')
@require_roles(User.Role.COACH)
def team_formation_publish_view(request, team_id):
    user = request.api_user
    team = get_object_or_404(Team, pk=team_id, club=user.club)

    if not user_has_team_access(user, team, TeamAssignment.AssignmentRole.COACH):
        return json_error('You do not have access to publish this team formation.', status=403)

    payload = parse_json(request)
    previous_published = (
        TeamFormation.objects.prefetch_related('slots__player')
        .filter(team=team, status=TeamFormation.Status.PUBLISHED)
        .first()
    )
    previous_notes = (
        {slot.player_id: slot.note.strip() for slot in previous_published.slots.all()}
        if previous_published
        else {}
    )

    if 'slots' in payload or 'formation_type' in payload:
        formation_type, slots, error_response = validate_formation_payload(payload, team)
        if error_response:
            return error_response
    else:
        draft = (
            TeamFormation.objects.prefetch_related('slots__player')
            .filter(team=team, status=TeamFormation.Status.DRAFT)
            .first()
        )
        if not draft:
            return json_error('Save a draft before publishing this formation.')
        formation_type = draft.formation_type
        slots = formation_slots_from_existing(draft)

    if not slots:
        return json_error('A formation must include at least one player before publishing.')

    with transaction.atomic():
        published = save_team_formation(team, user, TeamFormation.Status.PUBLISHED, formation_type, slots)
        create_formation_publish_announcement(published, user)
        for slot in published.slots.select_related('player').all():
            note = slot.note.strip()
            if note and previous_notes.get(slot.player_id, '') != note:
                create_formation_note_announcement(published, slot.player, user)

    return JsonResponse(
        {
            'detail': 'Formation published.',
            'team': serialize_team(team),
            'published': serialize_team_formation(published, viewer=user),
        }
    )


@csrf_exempt
@require_methods('GET', 'POST')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def announcements_view(request):
    user = request.api_user

    if request.method == 'POST':
        if user.role not in [User.Role.COACH, User.Role.ADMIN]:
            return json_error('You do not have permission to create announcements.', status=403)

        payload = parse_json(request)
        raw_team_ids = payload.get('team_ids')
        if raw_team_ids is None and payload.get('team_id'):
            raw_team_ids = [payload.get('team_id')]
        if raw_team_ids is None:
            raw_team_ids = []
        if not isinstance(raw_team_ids, list):
            return json_error('team_ids must be a list of team ids.')

        raw_coach_ids = payload.get('coach_ids', [])
        if not isinstance(raw_coach_ids, list):
            return json_error('coach_ids must be a list of coach ids.')

        target_audience = payload.get('target_audience', Announcement.TargetAudience.TEAMS)
        title = payload.get('title', '').strip()
        content = payload.get('content', '').strip()
        priority = payload.get('priority', Announcement.Priority.NORMAL)
        is_pinned = bool(payload.get('is_pinned', False)) if user.role == User.Role.ADMIN else False

        if not title:
            return json_error('A title is required.')
        if not content:
            return json_error('Announcement content is required.')
        if priority not in Announcement.Priority.values:
            return json_error('A valid priority is required.')
        if target_audience not in Announcement.TargetAudience.values:
            return json_error('A valid target audience is required.')
        if target_audience == Announcement.TargetAudience.PLAYERS:
            return json_error('Player-specific announcements are created by system workflows.', status=403)

        if user.role == User.Role.COACH:
            target_audience = Announcement.TargetAudience.TEAMS
            if not raw_team_ids:
                return json_error('A team is required.')

        team_ids = list(dict.fromkeys(raw_team_ids))
        coach_ids = list(dict.fromkeys(raw_coach_ids))
        teams = []
        coaches = []

        if target_audience == Announcement.TargetAudience.TEAMS:
            if not team_ids:
                return json_error('At least one team is required.')
            teams = list(Team.objects.filter(pk__in=team_ids, club=user.club))
            if len(teams) != len(team_ids):
                return json_error('One or more selected teams do not exist.', status=404)
            for team in teams:
                if not user_has_team_access(user, team, TeamAssignment.AssignmentRole.COACH):
                    return json_error(
                        'You do not have access to create announcements for one or more selected teams.',
                        status=403,
                    )
        elif target_audience == Announcement.TargetAudience.COACHES:
            if user.role != User.Role.ADMIN:
                return json_error('Only admins can target individual coaches.', status=403)
            if not coach_ids:
                return json_error('At least one coach is required.')
            coaches = list(
                User.objects.filter(
                    pk__in=coach_ids,
                    club=user.club,
                    role=User.Role.COACH,
                    is_active=True,
                )
            )
            if len(coaches) != len(coach_ids):
                return json_error('One or more selected coaches do not exist.', status=404)
        elif target_audience == Announcement.TargetAudience.ALL and user.role != User.Role.ADMIN:
            return json_error('Only admins can broadcast to all club members.', status=403)

        announcement = Announcement.objects.create(
            team=teams[0] if teams else None,
            target_audience=target_audience,
            title=title,
            content=content,
            priority=priority,
            is_pinned=is_pinned,
            created_by=user,
        )
        if teams:
            announcement.target_teams.set(teams)
        if coaches:
            announcement.target_coaches.set(coaches)
        record_admin_action(
            user,
            'announcement.created',
            target=announcement,
            metadata={
                'target_audience': target_audience,
                'team_ids': [team.id for team in teams],
                'coach_ids': [coach.id for coach in coaches],
                'priority': priority,
                'is_pinned': is_pinned,
            },
        )

        announcement = (
            Announcement.objects.select_related('team', 'created_by')
            .prefetch_related('target_teams', 'target_coaches', 'target_players')
            .get(pk=announcement.pk)
        )
        return JsonResponse(
            {
                'detail': 'Announcement published successfully.',
                'announcement': serialize_announcement(announcement),
            },
            status=201,
        )

    announcements = visible_announcements_for_user(user).order_by('-is_pinned', '-created_at')

    return JsonResponse({'results': [serialize_announcement(item) for item in announcements.distinct()]})


@csrf_exempt
@require_methods('PATCH')
@require_roles(User.Role.ADMIN)
def announcement_pin_view(request, announcement_id):
    user = request.api_user
    announcement = get_object_or_404(admin_club_announcements(user), pk=announcement_id)
    payload = parse_json(request)
    is_pinned = payload.get('is_pinned')

    if not isinstance(is_pinned, bool):
        return json_error('is_pinned must be a boolean value.')

    announcement.is_pinned = is_pinned
    announcement.save(update_fields=['is_pinned', 'updated_at'])
    record_admin_action(
        user,
        'announcement.pinned' if is_pinned else 'announcement.unpinned',
        target=announcement,
        metadata={'is_pinned': is_pinned},
    )

    announcement = (
        Announcement.objects.select_related('team', 'created_by')
        .prefetch_related('target_teams', 'target_coaches', 'target_players')
        .get(pk=announcement.pk)
    )
    return JsonResponse(
        {
            'detail': 'Announcement pinned.' if is_pinned else 'Announcement unpinned.',
            'announcement': serialize_announcement(announcement),
        }
    )


@csrf_exempt
@require_methods('GET', 'POST')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def sessions_view(request):
    user = request.api_user

    if request.method == 'POST':
        if user.role not in [User.Role.COACH, User.Role.ADMIN]:
            return json_error('You do not have permission to create sessions.', status=403)

        payload = parse_json(request)
        team_id = payload.get('team_id')
        title = payload.get('title', '').strip()
        session_type = payload.get('session_type', Session.SessionType.PRACTICE)
        scheduled_at = parse_scheduled_at(payload.get('scheduled_at'))
        duration_minutes = payload.get('duration_minutes')
        location = payload.get('location', '').strip()
        opponent = payload.get('opponent', '').strip()
        description = payload.get('description', '').strip()

        if not team_id:
            return json_error('A team is required.')
        if not title:
            return json_error('A session title is required.')
        if session_type not in Session.SessionType.values:
            return json_error('A valid session type is required.')
        if not scheduled_at:
            return json_error('A valid scheduled date and time is required.')
        if duration_minutes in [None, '']:
            return json_error('A session duration is required.')

        try:
            duration_minutes = int(duration_minutes)
        except (TypeError, ValueError):
            return json_error('Duration must be a whole number of minutes.')

        if duration_minutes <= 0:
            return json_error('Duration must be greater than zero.')
        if not location:
            return json_error('A location is required.')
        time_error = validate_session_time(scheduled_at)
        if time_error:
            return time_error

        team = get_object_or_404(Team, pk=team_id, club=user.club)
        if not user_has_team_access(user, team, TeamAssignment.AssignmentRole.COACH):
            return json_error('You do not have access to create sessions for this team.', status=403)
        conflict_error = validate_session_conflict(team, scheduled_at, duration_minutes, location=location)
        if conflict_error:
            return conflict_error

        with transaction.atomic():
            session = Session.objects.create(
                team=team,
                title=title,
                session_type=session_type,
                scheduled_at=scheduled_at,
                duration_minutes=duration_minutes,
                location=location,
                opponent=opponent,
                description=description,
                created_by=user,
            )

            player_ids = list(
                TeamAssignment.objects.filter(
                    team=team,
                    role=TeamAssignment.AssignmentRole.PLAYER,
                    active=True,
                ).values_list('user_id', flat=True)
            )
            RSVP.objects.bulk_create(
                [
                    RSVP(
                        session=session,
                        player_id=player_id,
                        status=RSVP.Status.PENDING,
                    )
                    for player_id in player_ids
                ]
            )
            create_session_announcement(session, user)
            record_admin_action(
                user,
                'session.created',
                target=session,
                metadata={
                    'team_id': team.id,
                    'team': get_team_display_name(team),
                    'scheduled_at': session.scheduled_at.isoformat(),
                    'player_rsvp_count': len(player_ids),
                },
            )

        session = (
            Session.objects.select_related('team')
            .prefetch_related(SESSION_RSVP_PREFETCH, SESSION_ATTENDANCE_PREFETCH)
            .get(pk=session.pk)
        )
        return JsonResponse(
            {
                'detail': 'Session created successfully.',
                'session': serialize_session(session, user=user),
            },
            status=201,
        )

    sessions = (
        Session.objects.select_related('team')
        .prefetch_related(SESSION_RSVP_PREFETCH, SESSION_ATTENDANCE_PREFETCH)
        .filter(team__club=user.club)
        .order_by('scheduled_at')
    )

    if user.role == User.Role.PLAYER:
        sessions = sessions.filter(
            team__assignments__user=user,
            team__assignments__role=TeamAssignment.AssignmentRole.PLAYER,
            team__assignments__active=True,
        )
    elif user.role == User.Role.COACH:
        sessions = sessions.filter(
            team__assignments__user=user,
            team__assignments__role=TeamAssignment.AssignmentRole.COACH,
            team__assignments__active=True,
        )

    return JsonResponse({'results': [serialize_session(session, user=user) for session in sessions.distinct()]})


@csrf_exempt
@require_methods('POST')
@require_roles(User.Role.PLAYER)
def session_rsvp_view(request, session_id):
    user = request.api_user
    session = get_object_or_404(Session.objects.select_related('team'), pk=session_id, team__club=user.club)

    if not user_has_team_access(user, session.team, TeamAssignment.AssignmentRole.PLAYER):
        return json_error('You are not assigned to this team.', status=403)

    payload = parse_json(request)
    status = payload.get('status')
    if status not in RSVP.Status.values:
        return json_error('A valid RSVP status is required.')

    rsvp, _ = RSVP.objects.update_or_create(
        session=session,
        player=user,
        defaults={'status': status},
    )

    return JsonResponse(
        {
            'detail': 'RSVP updated successfully.',
            'rsvp': {
                'session_id': rsvp.session_id,
                'player_id': rsvp.player_id,
                'status': rsvp.status,
                'responded_at': rsvp.responded_at.isoformat(),
            },
        }
    )


@csrf_exempt
@require_methods('PATCH')
@require_roles(User.Role.COACH, User.Role.ADMIN)
def session_detail_view(request, session_id):
    user = request.api_user
    session = get_object_or_404(
        Session.objects.select_related('team').prefetch_related(
            SESSION_RSVP_PREFETCH,
            SESSION_ATTENDANCE_PREFETCH,
        ),
        pk=session_id,
        team__club=user.club,
    )

    if not user_has_team_access(user, session.team, TeamAssignment.AssignmentRole.COACH):
        return json_error('You do not have access to edit this session.', status=403)

    payload = parse_json(request)
    title = payload.get('title', session.title).strip()
    session_type = payload.get('session_type', session.session_type)
    scheduled_at = parse_scheduled_at(payload.get('scheduled_at', session.scheduled_at.isoformat()))
    duration_minutes = payload.get('duration_minutes', session.duration_minutes)
    location = payload.get('location', session.location).strip()
    opponent = payload.get('opponent', session.opponent).strip()
    description = payload.get('description', session.description).strip()

    if not title:
        return json_error('A session title is required.')
    if session_type not in Session.SessionType.values:
        return json_error('A valid session type is required.')
    if not scheduled_at:
        return json_error('A valid scheduled date and time is required.')

    try:
        duration_minutes = int(duration_minutes)
    except (TypeError, ValueError):
        return json_error('Duration must be a whole number of minutes.')

    if duration_minutes <= 0:
        return json_error('Duration must be greater than zero.')
    if not location:
        return json_error('A location is required.')
    time_error = validate_session_time(scheduled_at)
    if time_error:
        return time_error
    conflict_error = validate_session_conflict(
        session.team,
        scheduled_at,
        duration_minutes,
        location=location,
        exclude_session_id=session.id,
    )
    if conflict_error:
        return conflict_error

    changed_fields = []
    for field_name, label, next_value in [
        ('title', 'title', title),
        ('session_type', 'type', session_type),
        ('scheduled_at', 'time', scheduled_at),
        ('duration_minutes', 'duration', duration_minutes),
        ('location', 'location', location),
        ('opponent', 'opponent', opponent),
        ('description', 'description', description),
    ]:
        if getattr(session, field_name) != next_value:
            changed_fields.append(label)

    with transaction.atomic():
        session.title = title
        session.session_type = session_type
        session.scheduled_at = scheduled_at
        session.duration_minutes = duration_minutes
        session.location = location
        session.opponent = opponent
        session.description = description
        session.save(
            update_fields=[
                'title',
                'session_type',
                'scheduled_at',
                'duration_minutes',
                'location',
                'opponent',
                'description',
            ]
        )
        if changed_fields:
            create_session_announcement(session, user, changed_fields=changed_fields)
            record_admin_action(
                user,
                'session.updated',
                target=session,
                metadata={
                    'team_id': session.team_id,
                    'changed_fields': changed_fields,
                    'scheduled_at': session.scheduled_at.isoformat(),
                },
            )

    session = (
        Session.objects.select_related('team')
        .prefetch_related(SESSION_RSVP_PREFETCH, SESSION_ATTENDANCE_PREFETCH)
        .get(pk=session.pk)
    )
    return JsonResponse(
        {
            'detail': 'Session updated successfully.',
            'session': serialize_session(session, user=user),
        }
    )


@csrf_exempt
@require_methods('PATCH')
@require_roles(User.Role.COACH, User.Role.ADMIN)
def session_attendance_view(request, session_id):
    user = request.api_user
    session = get_object_or_404(Session.objects.select_related('team'), pk=session_id, team__club=user.club)

    if not user_has_team_access(user, session.team, TeamAssignment.AssignmentRole.COACH):
        return json_error('You do not have access to record attendance for this session.', status=403)

    if session.scheduled_at >= timezone.now():
        return json_error('Attendance can only be recorded for completed sessions.', status=400)

    payload = parse_json(request)
    player_id = payload.get('player_id')
    status = payload.get('status')

    if not player_id:
        return json_error('A player id is required.')
    if status not in AttendanceRecord.Status.values:
        return json_error('A valid attendance status is required.')

    player_assignment = TeamAssignment.objects.filter(
        user_id=player_id,
        team=session.team,
        role=TeamAssignment.AssignmentRole.PLAYER,
        active=True,
    ).first()
    if not player_assignment:
        return json_error('That player is not on the active roster for this session.', status=400)

    record, _ = AttendanceRecord.objects.update_or_create(
        session=session,
        player_id=player_id,
        defaults={
            'status': status,
            'recorded_by': user,
        },
    )
    record_admin_action(
        user,
        'attendance.updated',
        target=session,
        metadata={
            'player_id': player_id,
            'status': status,
            'team_id': session.team_id,
        },
    )

    return JsonResponse(
        {
            'detail': 'Attendance updated successfully.',
            'attendance': {
                'session_id': record.session_id,
                'player_id': record.player_id,
                'status': record.status,
                'recorded_at': record.recorded_at.isoformat(),
            },
        }
    )


@require_methods('GET')
@require_roles(User.Role.COACH, User.Role.ADMIN)
def session_responses_view(request, session_id):
    user = request.api_user
    session = get_object_or_404(
        Session.objects.select_related('team').prefetch_related(
            SESSION_RSVP_PREFETCH,
            SESSION_ATTENDANCE_PREFETCH,
        ),
        pk=session_id,
        team__club=user.club,
    )

    if not user_has_team_access(user, session.team, TeamAssignment.AssignmentRole.COACH):
        return json_error('You do not have access to this session.', status=403)

    attendance_by_player_id = {
        record.player_id: record for record in session.attendance_records.all()
    }
    responses = RSVP.objects.filter(session=session).select_related(
        'player',
        'player__emergency_contact',
    ).order_by('player__first_name', 'player__last_name', 'player__username')

    return JsonResponse(
        {
            'session': serialize_session(session, user=user),
            'results': [
                {
                    **serialize_session_response(
                        response,
                        include_contact_details=True,
                        attendance_status=attendance_by_player_id.get(response.player_id).status
                        if attendance_by_player_id.get(response.player_id)
                        else None,
                        attendance_recorded_at=attendance_by_player_id.get(response.player_id).recorded_at.isoformat()
                        if attendance_by_player_id.get(response.player_id)
                        else None,
                    ),
                    'responded_at': response.responded_at.isoformat(),
                }
                for response in responses
            ],
        }
    )


@require_methods('GET')
@require_roles(User.Role.PLAYER)
def attendance_history_view(request):
    user = request.api_user
    records = (
        AttendanceRecord.objects.select_related('session', 'session__team')
        .filter(player=user, session__team__club=user.club)
        .order_by('-session__scheduled_at')
    )
    return JsonResponse({'results': [serialize_attendance_record(record) for record in records]})


@require_methods('GET')
@require_roles(User.Role.PLAYER)
def player_registrations_view(request):
    registrations = (
        Registration.objects.select_related('player', 'team')
        .filter(player=request.api_user, team__club=request.api_user.club)
        .order_by('team__name')
    )

    return JsonResponse(serialize_registrations_payload(registrations))


@require_methods('GET')
@require_roles(User.Role.ADMIN)
def admin_audit_logs_view(request):
    logs = AdminAuditLog.objects.select_related('actor').filter(club=request.api_user.club)
    action = request.GET.get('action', '').strip()
    target_type = request.GET.get('target_type', '').strip()

    if action:
        logs = logs.filter(action=action)
    if target_type:
        logs = logs.filter(target_type=target_type)

    try:
        limit = int(request.GET.get('limit', 100))
    except (TypeError, ValueError):
        limit = 100
    limit = min(max(limit, 1), 250)

    return JsonResponse({'results': [serialize_admin_audit_log(entry) for entry in logs[:limit]]})


@require_methods('GET')
@require_roles(User.Role.COACH)
def coach_registrations_view(request):
    coach_team_ids = team_ids_for_user(request.api_user, TeamAssignment.AssignmentRole.COACH)
    registrations = (
        Registration.objects.select_related('player', 'team')
        .filter(team__club=request.api_user.club, team_id__in=coach_team_ids)
        .order_by('team__name', 'player__first_name')
    )

    return JsonResponse(serialize_registrations_payload(registrations))


@csrf_exempt
@require_methods('GET', 'POST')
@require_roles(User.Role.ADMIN)
def admin_registrations_view(request):
    user = request.api_user
    if request.method == 'POST':
        payload = parse_json(request)
        player_id = payload.get('player_id')
        team_id = payload.get('team_id')
        completed_documents = payload.get('completed_documents', 0)
        total_documents = payload.get('total_documents', 0)
        notes = payload.get('notes', '').strip()

        if not player_id:
            return json_error('A player id is required.')
        if not team_id:
            return json_error('A team id is required.')
        player = User.objects.filter(pk=player_id, role=User.Role.PLAYER, club=user.club).first()
        if not player:
            return json_error('The selected player does not exist.', status=404)
        if not player.is_active:
            return json_error('Inactive players cannot receive new registrations.', status=400)

        team = Team.objects.filter(pk=team_id, club=user.club).first()
        if not team:
            return json_error('The selected team does not exist.', status=404)

        status, completed_documents, total_documents, validation_error = _validate_registration_progress(
            completed_documents,
            total_documents,
        )
        if validation_error:
            return validation_error

        registration, created = Registration.objects.get_or_create(
            player=player,
            team=team,
            defaults={
                'status': status,
                'completed_documents': completed_documents,
                'total_documents': total_documents,
                'notes': notes,
            },
        )

        if not created:
            return json_error(
                'That player already has a registration record for this team.',
                status=409,
                code='registration_exists',
            )

        registration = Registration.objects.select_related('player', 'team').get(pk=registration.pk)
        record_admin_action(
            user,
            'registration.created',
            target=registration,
            metadata={
                'player_id': player.id,
                'team_id': team.id,
                'status': registration.status,
                'completed_documents': completed_documents,
                'total_documents': total_documents,
            },
        )
        return JsonResponse(
            {
                'detail': 'Registration created successfully.',
                'registration': serialize_registration(registration),
            },
            status=201,
        )

    registrations = Registration.objects.select_related('player', 'team').filter(
        team__club=user.club,
        player__club=user.club,
    ).order_by(
        'team__name',
        'player__first_name',
    )
    return JsonResponse(serialize_registrations_payload(registrations))


def derive_registration_status(completed_documents, total_documents):
    if total_documents <= 0 or completed_documents <= 0:
        return Registration.Status.PENDING
    if completed_documents >= total_documents:
        return Registration.Status.COMPLETE
    return Registration.Status.INCOMPLETE


def _validate_registration_progress(completed_documents, total_documents):
    try:
        completed_documents = int(completed_documents)
        total_documents = int(total_documents)
    except (TypeError, ValueError):
        return None, None, None, json_error('Document counts must be whole numbers.')

    if completed_documents < 0 or total_documents < 0:
        return None, None, None, json_error('Document counts cannot be negative.')

    if completed_documents > total_documents:
        return None, None, None, json_error('Completed documents cannot exceed total documents.')

    status = derive_registration_status(completed_documents, total_documents)
    return status, completed_documents, total_documents, None


@csrf_exempt
@require_methods('PATCH')
@require_roles(User.Role.ADMIN)
def admin_registration_detail_view(request, registration_id):
    registration = get_object_or_404(
        Registration.objects.select_related('player', 'team'),
        pk=registration_id,
        team__club=request.api_user.club,
        player__club=request.api_user.club,
    )

    payload = parse_json(request)
    completed_documents = payload.get('completed_documents', registration.completed_documents)
    total_documents = payload.get('total_documents', registration.total_documents)
    notes = payload.get('notes', registration.notes)
    notes = notes.strip() if isinstance(notes, str) else registration.notes

    status, completed_documents, total_documents, validation_error = _validate_registration_progress(
        completed_documents,
        total_documents,
    )
    if validation_error:
        return validation_error

    registration.status = status
    registration.completed_documents = completed_documents
    registration.total_documents = total_documents
    registration.notes = notes
    registration.save(
        update_fields=[
            'status',
            'completed_documents',
            'total_documents',
            'notes',
            'updated_at',
        ]
    )
    record_admin_action(
        request.api_user,
        'registration.updated',
        target=registration,
        metadata={
            'player_id': registration.player_id,
            'team_id': registration.team_id,
            'status': registration.status,
            'completed_documents': completed_documents,
            'total_documents': total_documents,
        },
    )

    registration = Registration.objects.select_related('player', 'team').get(pk=registration.pk)
    return JsonResponse(
        {
            'detail': 'Registration updated successfully.',
            'registration': serialize_registration(registration),
        }
    )


@csrf_exempt
@require_methods('GET', 'PATCH')
@require_roles(User.Role.PLAYER, User.Role.COACH, User.Role.ADMIN)
def profile_view(request):
    user = request.api_user

    if request.method == 'PATCH':
        payload = parse_json(request)
        next_email = payload.get('email', user.email).strip().lower()
        if (
            next_email
            and next_email != user.email
            and User.objects.filter(email__iexact=next_email).exclude(pk=user.pk).exists()
        ):
            return json_error('That email address is already in use.', status=400)

        user.first_name = payload.get('first_name', user.first_name)
        user.last_name = payload.get('last_name', user.last_name)
        user.email = next_email or user.email
        user.phone = payload.get('phone', user.phone)
        user.address = payload.get('address', user.address)
        update_fields = ['first_name', 'last_name', 'email', 'phone', 'address']

        if user.role == User.Role.PLAYER and 'position' in payload:
            next_position = normalize_player_position(payload.get('position'))
            if not next_position:
                return json_error('A player position is required.', status=400)
            if next_position not in User.Position.values:
                return json_error('A valid player position is required.', status=400)
            user.position = next_position
            update_fields.append('position')

        if user.role == User.Role.PLAYER and 'jersey_number' in payload:
            next_jersey_number, jersey_error = normalize_jersey_number(payload.get('jersey_number'))
            if jersey_error:
                return jersey_error
            user.jersey_number = next_jersey_number
            update_fields.append('jersey_number')

        user.save(update_fields=update_fields)

        emergency_payload = payload.get('emergency_contact')
        if emergency_payload is not None and user.role == User.Role.PLAYER:
            if not isinstance(emergency_payload, dict):
                return json_error('Emergency contact details must be sent as an object.', status=400)

            contact_defaults = {
                'name': str(emergency_payload.get('name', '')).strip(),
                'relationship': str(emergency_payload.get('relationship', '')).strip(),
                'phone': normalize_phone_number(emergency_payload.get('phone', '')),
                'alternate_phone': normalize_phone_number(
                    emergency_payload.get('alternate_phone', '')
                ),
                'notes': str(emergency_payload.get('notes', '')).strip(),
            }

            if any(contact_defaults.values()):
                EmergencyContact.objects.update_or_create(
                    user=user,
                    defaults=contact_defaults,
                )
            else:
                EmergencyContact.objects.filter(user=user).delete()

    emergency_contact = getattr(user, 'emergency_contact', None)
    required_fields = ProfileFieldRequirement.objects.filter(
        club=user.club,
        role=user.role,
    ).order_by('label')
    assigned_teams = [
        {
            'team_id': assignment.team_id,
            'team_name': assignment.team.name,
            'team_display_name': get_team_display_name(assignment.team),
            'assignment_role': assignment.role,
        }
        for assignment in TeamAssignment.objects.select_related('team').filter(user=user, active=True)
    ]

    return JsonResponse(
        {
            'user': serialize_user(user),
            'emergency_contact': serialize_emergency_contact(emergency_contact),
            'required_fields': [serialize_required_field(field) for field in required_fields],
            'assigned_teams': assigned_teams,
        }
    )


@csrf_exempt
@require_methods('POST')
@require_roles(User.Role.ADMIN)
def admin_teams_view(request):
    user = request.api_user
    payload = parse_json(request)
    name = payload.get('name', '').strip()
    age_group = payload.get('age_group', '').strip()

    if not name:
        return json_error('A team name is required.')
    if len(name) > 100:
        return json_error('Team name must be 100 characters or fewer.', status=400)
    if len(age_group) > 50:
        return json_error('Age group must be 50 characters or fewer.', status=400)

    if Team.objects.filter(club=user.club, name__iexact=name).exists():
        return json_error('A team with that name already exists.', status=400)

    team = Team.objects.create(club=user.club, name=name, age_group=age_group)
    record_admin_action(
        user,
        'team.created',
        target=team,
        metadata={'name': team.name, 'age_group': team.age_group},
    )
    return JsonResponse(
        {
            'detail': 'Team created successfully.',
            'team': serialize_team(team),
        },
        status=201,
    )


@csrf_exempt
@require_methods('POST')
@require_roles(User.Role.ADMIN)
def admin_team_players_view(request, team_id):
    team = get_object_or_404(Team, pk=team_id, club=request.api_user.club)
    payload = parse_json(request)
    player_id = payload.get('player_id')

    if not player_id:
        return json_error('A player id is required.')

    player = User.objects.filter(
        pk=player_id,
        role=User.Role.PLAYER,
        club=request.api_user.club,
    ).first()
    if not player:
        return json_error('The selected player does not exist.', status=404)
    if not player.is_active:
        return json_error('Inactive players cannot be added to a team roster.', status=400)

    registration = Registration.objects.filter(team=team, player=player).first()
    if not registration:
        return json_error(
            'Player must have a registration record for this team before being added to the roster.',
            status=400,
            code='missing_registration',
        )

    assignment, created = TeamAssignment.objects.get_or_create(
        user=player,
        team=team,
        role=TeamAssignment.AssignmentRole.PLAYER,
        defaults={'active': True},
    )

    if not created and assignment.active:
        return json_error(
            'Player is already assigned to this team.',
            status=409,
            code='already_assigned',
        )

    if not assignment.active:
        assignment.active = True
        assignment.save(update_fields=['active'])

    future_sessions = Session.objects.filter(team=team, scheduled_at__gte=timezone.now())
    for session in future_sessions:
        RSVP.objects.get_or_create(
            session=session,
            player=player,
            defaults={'status': RSVP.Status.PENDING},
        )
    record_admin_action(
        request.api_user,
        'team.player_added',
        target=team,
        metadata={
            'player_id': player.id,
            'player': player.get_full_name() or player.username,
            'future_rsvps_checked': future_sessions.count(),
        },
    )

    return JsonResponse(
        {
            'detail': 'Player added to team roster successfully.',
            'player': serialize_available_team_player(registration),
        },
        status=201,
    )


@csrf_exempt
@require_methods('DELETE')
@require_roles(User.Role.ADMIN)
def admin_team_player_detail_view(request, team_id, player_id):
    assignment = TeamAssignment.objects.filter(
        team_id=team_id,
        user_id=player_id,
        role=TeamAssignment.AssignmentRole.PLAYER,
        active=True,
        team__club=request.api_user.club,
        user__club=request.api_user.club,
    ).first()
    if not assignment:
        return json_error('Player is not currently assigned to this team.', status=404)

    assignment.active = False
    assignment.save(update_fields=['active'])

    RSVP.objects.filter(
        player_id=player_id,
        session__team_id=team_id,
        session__scheduled_at__gte=timezone.now(),
    ).delete()
    record_admin_action(
        request.api_user,
        'team.player_removed',
        target=assignment.team,
        metadata={
            'player_id': assignment.user_id,
            'player': assignment.user.get_full_name() or assignment.user.username,
        },
    )

    return JsonResponse({'detail': 'Player removed from the active roster.'})


@csrf_exempt
@require_methods('GET', 'POST')
@require_roles(User.Role.ADMIN)
def admin_users_view(request):
    admin_user = request.api_user
    if request.method == 'POST':
        payload = parse_json(request)
        full_name = payload.get('full_name', '').strip()
        email = payload.get('email', '').strip().lower()
        password = payload.get('password', '').strip()
        role = payload.get('role', User.Role.PLAYER)
        position = normalize_player_position(payload.get('position'))
        jersey_number, jersey_error = normalize_jersey_number(payload.get('jersey_number'))
        if jersey_error:
            return jersey_error
        team_ids = payload.get('team_ids', [])

        if not full_name:
            return json_error('A full name is required.')

        if role not in User.Role.values:
            return json_error('A valid role is required.')

        if not isinstance(team_ids, list):
            return json_error('team_ids must be a list of team ids.')

        if role != User.Role.COACH and team_ids:
            return json_error(
                'Teams can only be assigned when creating a coach account.',
                status=400,
            )

        if role == User.Role.PLAYER:
            if not position:
                return json_error('A player position is required.', status=400)
            if position not in User.Position.values:
                return json_error('A valid player position is required.', status=400)
        else:
            position = ''
            jersey_number = ''

        teams = list(Team.objects.filter(club=admin_user.club, id__in=team_ids))
        if role == User.Role.COACH and len(teams) != len(set(team_ids)):
            return json_error('One or more teams do not exist.', status=404)

        generated_email = False
        if not email:
            email = generate_unique_club_email(full_name, admin_user.club)
            generated_email = True
        elif User.objects.filter(email__iexact=email).exists():
            return json_error('That email address is already in use.', status=400)

        generated_password = False
        if not password:
            password = DEFAULT_ADMIN_CREATED_PASSWORD
            generated_password = True

        first_name, last_name = split_full_name(full_name)
        user = User(
            username=email,
            email=email,
            first_name=first_name,
            last_name=last_name,
            role=role,
            position=position,
            jersey_number=jersey_number,
            club=admin_user.club,
        )

        if password != DEFAULT_ADMIN_CREATED_PASSWORD:
            try:
                validate_password(password, user=user)
            except ValidationError as exc:
                return json_error(exc.messages[0], status=400)

        user.set_password(password)

        with transaction.atomic():
            try:
                user.save()
            except IntegrityError:
                return json_error('That email address is already in use.', status=400)

            assigned_teams = []
            if role == User.Role.COACH:
                TeamAssignment.objects.bulk_create(
                    [
                        TeamAssignment(
                            user=user,
                            team=team,
                            role=TeamAssignment.AssignmentRole.COACH,
                        )
                        for team in teams
                    ]
                )
                assigned_teams = [
                    {
                        'team_id': team.id,
                        'team_name': team.name,
                        'team_display_name': get_team_display_name(team),
                        'assignment_role': TeamAssignment.AssignmentRole.COACH,
                    }
                    for team in teams
                ]

            record_admin_action(
                admin_user,
                'user.created',
                target=user,
                metadata={
                    'role': role,
                    'generated_email': generated_email,
                    'used_default_password': generated_password or password == DEFAULT_ADMIN_CREATED_PASSWORD,
                    'team_ids': [team.id for team in teams],
                },
            )

        return JsonResponse(
            {
                'detail': 'User created successfully.',
                'user': {
                    **serialize_user(user),
                    'assigned_teams': assigned_teams,
                },
                'generated_credentials': {
                    'email': email,
                    'password': password,
                    'used_generated_email': generated_email,
                    'used_default_password': generated_password or password == DEFAULT_ADMIN_CREATED_PASSWORD,
                },
            },
            status=201,
        )

    users = User.objects.filter(club=admin_user.club).order_by('date_joined')
    team_assignments = TeamAssignment.objects.select_related('team', 'user').filter(
        active=True,
        user__club=admin_user.club,
        team__club=admin_user.club,
    )
    assignments_by_user = {}
    for assignment in team_assignments:
        assignments_by_user.setdefault(assignment.user_id, []).append(
            {
                'team_id': assignment.team_id,
                'team_name': assignment.team.name,
                'team_display_name': get_team_display_name(assignment.team),
                'assignment_role': assignment.role,
            }
        )
    player_registrations = (
        Registration.objects.select_related('team')
        .filter(player__in=users, player__role=User.Role.PLAYER)
        .order_by('team__name', 'team__age_group', 'team__id')
    )
    registrations_by_player = {}
    for registration in player_registrations:
        registrations_by_player.setdefault(registration.player_id, []).append(
            {
                'team_id': registration.team_id,
                'team_name': registration.team.name,
                'team_display_name': get_team_display_name(registration.team),
            }
        )

    return JsonResponse(
        {
            'results': [
                {
                    **serialize_user(user),
                    'assigned_teams': assignments_by_user.get(user.id, []),
                    'registered_teams': registrations_by_player.get(user.id, []),
                }
                for user in users
            ]
        }
    )


@csrf_exempt
@require_methods('PATCH')
@require_roles(User.Role.ADMIN)
def admin_user_status_view(request, user_id):
    user = get_object_or_404(User, pk=user_id, club=request.api_user.club)
    payload = parse_json(request)
    is_active = payload.get('is_active')

    if not isinstance(is_active, bool):
        return json_error('is_active must be a boolean value.')

    if user.pk == request.api_user.pk and not is_active:
        return json_error(
            'You cannot deactivate your own account.',
            status=400,
            code='cannot_deactivate_self',
        )

    if user.is_active != is_active:
        user.is_active = is_active
        user.save(update_fields=['is_active'])

        if not is_active:
            deactivate_user_membership(user)
        record_admin_action(
            request.api_user,
            'user.reactivated' if is_active else 'user.deactivated',
            target=user,
            metadata={'is_active': is_active},
        )

    return JsonResponse(
        {
            'detail': 'User reactivated successfully.' if is_active else 'User deactivated successfully.',
            'user': serialize_user(user),
        }
    )


@csrf_exempt
@require_methods('PATCH')
@require_roles(User.Role.ADMIN)
def admin_user_role_view(request, user_id):
    payload = parse_json(request)
    new_role = payload.get('role')
    if new_role not in User.Role.values:
        return json_error('A valid role is required.')

    user = get_object_or_404(User, pk=user_id, club=request.api_user.club)
    previous_role = user.role
    user.role = new_role
    update_fields = ['role']
    if new_role != User.Role.PLAYER:
        user.position = ''
        user.jersey_number = ''
        update_fields.extend(['position', 'jersey_number'])
    user.save(update_fields=update_fields)

    if new_role != User.Role.COACH:
        TeamAssignment.objects.filter(
            user=user,
            role=TeamAssignment.AssignmentRole.COACH,
        ).delete()

    record_admin_action(
        request.api_user,
        'user.role_updated',
        target=user,
        metadata={'previous_role': previous_role, 'role': new_role},
    )

    return JsonResponse({'detail': 'User role updated.', 'user': serialize_user(user)})


@csrf_exempt
@require_methods('PATCH')
@require_roles(User.Role.ADMIN)
def admin_user_detail_view(request, user_id):
    admin_user = request.api_user
    user = get_object_or_404(User, pk=user_id, club=admin_user.club)
    payload = parse_json(request)

    role = payload.get('role', user.role)
    if role not in User.Role.values:
        return json_error('A valid role is required.')

    coach_team_ids = payload.get('coach_team_ids', [])
    if not isinstance(coach_team_ids, list):
        return json_error('coach_team_ids must be a list of team ids.')

    player_team_id = payload.get('player_team_id', None)
    if player_team_id in ['', 0]:
        player_team_id = None
    if player_team_id is not None:
        try:
            player_team_id = int(player_team_id)
        except (TypeError, ValueError):
            return json_error('player_team_id must be a valid team id.', status=400)

    position = normalize_player_position(payload.get('position')) if role == User.Role.PLAYER else ''
    jersey_number, jersey_error = normalize_jersey_number(
        payload.get('jersey_number', user.jersey_number if role == User.Role.PLAYER else '')
    )
    if jersey_error:
        return jersey_error
    if role == User.Role.PLAYER:
        if not position or position not in User.Position.values:
            return json_error('A valid player position is required.', status=400)
    elif position:
        position = ''
    if role != User.Role.PLAYER:
        jersey_number = ''

    coach_teams = list(Team.objects.filter(club=admin_user.club, id__in=coach_team_ids))
    if role != User.Role.COACH and coach_team_ids:
        return json_error('coach_team_ids can only be used for coach users.', status=400)
    if role == User.Role.COACH and len(coach_teams) != len(set(coach_team_ids)):
        return json_error('One or more coach teams do not exist.', status=404)

    player_team = None
    if role == User.Role.PLAYER and player_team_id is not None:
        player_team = Team.objects.filter(pk=player_team_id, club=admin_user.club).first()
        if not player_team:
            return json_error('The selected player team does not exist.', status=404)

        registration_exists = Registration.objects.filter(
            player=user,
            player__club=admin_user.club,
            team=player_team,
            team__club=admin_user.club,
        ).exists()
        if not registration_exists:
            return json_error(
                'Players can only be assigned to teams they are registered for.',
                status=400,
                code='missing_registration',
            )

    if role != User.Role.PLAYER and player_team_id is not None:
        return json_error('player_team_id can only be used for player users.', status=400)

    previous_role = user.role
    previous_position = user.position
    previous_jersey_number = user.jersey_number

    with transaction.atomic():
        user.role = role
        user.position = position
        user.jersey_number = jersey_number
        user.save(update_fields=['role', 'position', 'jersey_number'])

        TeamAssignment.objects.filter(
            user=user,
            role=TeamAssignment.AssignmentRole.COACH,
        ).delete()

        if role == User.Role.COACH:
            TeamAssignment.objects.bulk_create(
                [
                    TeamAssignment(
                        user=user,
                        team=team,
                        role=TeamAssignment.AssignmentRole.COACH,
                    )
                    for team in coach_teams
                ]
            )
            sync_player_team_assignment(user, None)
        elif role == User.Role.PLAYER:
            sync_player_team_assignment(user, player_team)
        else:
            sync_player_team_assignment(user, None)
        record_admin_action(
            admin_user,
            'user.updated',
            target=user,
            metadata={
                'previous_role': previous_role,
                'role': role,
                'previous_position': previous_position,
                'position': position,
                'previous_jersey_number': previous_jersey_number,
                'jersey_number': jersey_number,
                'coach_team_ids': [team.id for team in coach_teams],
                'player_team_id': player_team.id if player_team else None,
            },
        )

    assigned_teams = [
        {
            'team_id': assignment.team_id,
            'team_name': assignment.team.name,
            'team_display_name': get_team_display_name(assignment.team),
            'assignment_role': assignment.role,
        }
        for assignment in TeamAssignment.objects.select_related('team').filter(user=user, active=True)
        if assignment.team.club_id == admin_user.club_id
    ]
    registered_teams = [
        {
            'team_id': registration.team_id,
            'team_name': registration.team.name,
            'team_display_name': get_team_display_name(registration.team),
        }
        for registration in Registration.objects.select_related('team')
        .filter(player=user, player__club=admin_user.club, team__club=admin_user.club)
        .order_by('team__name', 'team__age_group', 'team__id')
    ]

    return JsonResponse(
        {
            'detail': 'User details updated.',
            'user': {
                **serialize_user(user),
                'assigned_teams': assigned_teams,
                'registered_teams': registered_teams,
            },
        }
    )


@csrf_exempt
@require_methods('PUT')
@require_roles(User.Role.ADMIN)
def admin_user_teams_view(request, user_id):
    admin_user = request.api_user
    user = get_object_or_404(User, pk=user_id, club=admin_user.club)
    if user.role != User.Role.COACH:
        return json_error('Teams can only be assigned to coach users.', status=400)

    payload = parse_json(request)
    team_ids = payload.get('team_ids', [])
    if not isinstance(team_ids, list):
        return json_error('team_ids must be a list of team ids.')

    teams = list(Team.objects.filter(club=admin_user.club, id__in=team_ids))
    if len(teams) != len(set(team_ids)):
        return json_error('One or more teams do not exist.', status=404)

    TeamAssignment.objects.filter(
        user=user,
        role=TeamAssignment.AssignmentRole.COACH,
    ).delete()

    for team in teams:
        TeamAssignment.objects.create(
            user=user,
            team=team,
            role=TeamAssignment.AssignmentRole.COACH,
        )
    record_admin_action(
        admin_user,
        'user.teams_updated',
        target=user,
        metadata={'team_ids': [team.id for team in teams]},
    )

    return JsonResponse(
        {
            'detail': 'Coach team assignments updated.',
            'assigned_teams': [
                {
                    'team_id': team.id,
                    'team_name': team.name,
                    'team_display_name': get_team_display_name(team),
                }
                for team in teams
            ],
        }
    )


@csrf_exempt
@require_methods('GET', 'PATCH')
@require_roles(User.Role.ADMIN)
def admin_profile_fields_view(request):
    admin_user = request.api_user
    if request.method == 'PATCH':
        payload = parse_json(request)
        updates = payload.get('requirements', [])
        if not isinstance(updates, list):
            return json_error('requirements must be a list.')

        for item in updates:
            requirement = get_object_or_404(
                ProfileFieldRequirement,
                pk=item.get('id'),
                club=admin_user.club,
            )
            if 'label' in item:
                requirement.label = item['label']
            if 'required' in item:
                requirement.required = bool(item['required'])
            requirement.save(update_fields=['label', 'required'])
            record_admin_action(
                admin_user,
                'profile_field.updated',
                target=requirement,
                metadata={
                    'role': requirement.role,
                    'key': requirement.key,
                    'label': requirement.label,
                    'required': requirement.required,
                },
            )

    requirements = ProfileFieldRequirement.objects.filter(club=admin_user.club).order_by('role', 'label')
    grouped = {}
    for requirement in requirements:
        grouped.setdefault(requirement.role, []).append(serialize_required_field(requirement))

    return JsonResponse({'results': grouped})

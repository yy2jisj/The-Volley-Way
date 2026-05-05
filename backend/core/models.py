import secrets

from django.contrib.auth.models import AbstractUser
from django.db import models


class Club(models.Model):
    name = models.CharField(max_length=160, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class User(AbstractUser):
    class Role(models.TextChoices):
        PLAYER = 'player', 'Player'
        COACH = 'coach', 'Coach'
        ADMIN = 'admin', 'Admin'

    class Position(models.TextChoices):
        SETTER = 'setter', 'Setter'
        OUTSIDE_HITTER = 'outside_hitter', 'Outside Hitter'
        OPPOSITE = 'opposite', 'Opposite'
        MIDDLE_BLOCKER = 'middle_blocker', 'Middle Blocker'
        LIBERO = 'libero', 'Libero'

    club = models.ForeignKey('Club', on_delete=models.CASCADE, related_name='users')
    email = models.EmailField(unique=True)
    role = models.CharField(max_length=16, choices=Role.choices, default=Role.PLAYER)
    position = models.CharField(max_length=32, choices=Position.choices, blank=True)
    jersey_number = models.CharField(max_length=8, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    address = models.CharField(max_length=255, blank=True)

    def __str__(self):
        return self.get_full_name() or self.username


class Team(models.Model):
    club = models.ForeignKey('Club', on_delete=models.CASCADE, related_name='teams')
    name = models.CharField(max_length=100)
    age_group = models.CharField(max_length=50, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['club', 'name'], name='unique_team_name_per_club')
        ]

    def __str__(self):
        return self.name


class TeamAssignment(models.Model):
    class AssignmentRole(models.TextChoices):
        PLAYER = 'player', 'Player'
        COACH = 'coach', 'Coach'

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='team_assignments')
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='assignments')
    role = models.CharField(max_length=16, choices=AssignmentRole.choices)
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'team', 'role'],
                name='unique_team_assignment',
            )
        ]

    def __str__(self):
        return f'{self.user} -> {self.team} ({self.role})'


class EmergencyContact(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='emergency_contact')
    name = models.CharField(max_length=100)
    relationship = models.CharField(max_length=50)
    phone = models.CharField(max_length=32)
    alternate_phone = models.CharField(max_length=32, blank=True)
    notes = models.TextField(blank=True)

    def __str__(self):
        return f'Emergency Contact for {self.user}'


class ProfileFieldRequirement(models.Model):
    club = models.ForeignKey('Club', on_delete=models.CASCADE, related_name='profile_field_requirements')
    role = models.CharField(max_length=16, choices=User.Role.choices)
    key = models.CharField(max_length=50)
    label = models.CharField(max_length=100)
    required = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['club', 'role', 'key'],
                name='unique_required_field_for_role_per_club',
            )
        ]

    def __str__(self):
        return f'{self.role}: {self.label}'


class Registration(models.Model):
    class Status(models.TextChoices):
        COMPLETE = 'complete', 'Complete'
        INCOMPLETE = 'incomplete', 'Incomplete'
        PENDING = 'pending', 'Pending'

    player = models.ForeignKey(User, on_delete=models.CASCADE, related_name='registrations')
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='registrations')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    completed_documents = models.PositiveIntegerField(default=0)
    total_documents = models.PositiveIntegerField(default=0)
    notes = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['player', 'team'], name='unique_registration_per_team')
        ]

    def __str__(self):
        return f'{self.player} registration for {self.team}'


class Session(models.Model):
    class SessionType(models.TextChoices):
        PRACTICE = 'practice', 'Practice'
        MATCH = 'match', 'Match'
        FRIENDLY = 'friendly', 'Friendly'

    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='sessions')
    title = models.CharField(max_length=120)
    session_type = models.CharField(
        max_length=16,
        choices=SessionType.choices,
        default=SessionType.PRACTICE,
    )
    scheduled_at = models.DateTimeField()
    duration_minutes = models.PositiveIntegerField(default=90)
    location = models.CharField(max_length=120)
    opponent = models.CharField(max_length=120, blank=True)
    description = models.TextField(blank=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_sessions',
    )

    def __str__(self):
        return self.title


class Announcement(models.Model):
    class Priority(models.TextChoices):
        NORMAL = 'normal', 'Normal'
        IMPORTANT = 'important', 'Important'
        URGENT = 'urgent', 'Urgent'

    class TargetAudience(models.TextChoices):
        ALL = 'all', 'All members'
        TEAMS = 'teams', 'Selected teams'
        COACHES = 'coaches', 'Selected coaches'
        PLAYERS = 'players', 'Selected players'

    team = models.ForeignKey(
        Team,
        on_delete=models.CASCADE,
        related_name='announcements',
        null=True,
        blank=True,
    )
    target_audience = models.CharField(
        max_length=16,
        choices=TargetAudience.choices,
        default=TargetAudience.TEAMS,
    )
    target_teams = models.ManyToManyField(
        Team,
        blank=True,
        related_name='targeted_announcements',
    )
    target_coaches = models.ManyToManyField(
        User,
        blank=True,
        related_name='targeted_announcements',
    )
    target_players = models.ManyToManyField(
        User,
        blank=True,
        related_name='targeted_player_announcements',
    )
    title = models.CharField(max_length=160)
    content = models.TextField()
    priority = models.CharField(
        max_length=16,
        choices=Priority.choices,
        default=Priority.NORMAL,
    )
    is_pinned = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_announcements',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.title


class TeamFormation(models.Model):
    class FormationType(models.TextChoices):
        FIVE_ONE = '5-1', '5-1'
        SIX_TWO = '6-2', '6-2'
        FOUR_TWO = '4-2', '4-2'
        CUSTOM = 'custom', 'Custom'

    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        PUBLISHED = 'published', 'Published'

    club = models.ForeignKey('Club', on_delete=models.CASCADE, related_name='team_formations')
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='formations')
    status = models.CharField(max_length=16, choices=Status.choices)
    formation_type = models.CharField(
        max_length=16,
        choices=FormationType.choices,
        default=FormationType.FIVE_ONE,
    )
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_team_formations',
    )
    updated_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='updated_team_formations',
    )
    published_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='published_team_formations',
    )
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['team__name', 'status']
        constraints = [
            models.UniqueConstraint(
                fields=['team', 'status'],
                name='unique_team_formation_status',
            )
        ]
        indexes = [
            models.Index(fields=['club', 'status'], name='core_teamfo_club_id_status_idx'),
            models.Index(fields=['team', 'status'], name='core_teamfo_team_id_status_idx'),
        ]

    def __str__(self):
        return f'{self.team} {self.status} formation'


class TeamFormationSlot(models.Model):
    formation = models.ForeignKey(TeamFormation, on_delete=models.CASCADE, related_name='slots')
    player = models.ForeignKey(User, on_delete=models.CASCADE, related_name='formation_slots')
    slot = models.PositiveSmallIntegerField()
    label = models.CharField(max_length=40, blank=True)
    x = models.PositiveSmallIntegerField(default=50)
    y = models.PositiveSmallIntegerField(default=50)
    note = models.TextField(blank=True)

    class Meta:
        ordering = ['slot']
        constraints = [
            models.UniqueConstraint(
                fields=['formation', 'slot'],
                name='unique_formation_slot',
            ),
            models.UniqueConstraint(
                fields=['formation', 'player'],
                name='unique_formation_player',
            ),
        ]

    def __str__(self):
        return f'{self.formation} slot {self.slot}'


class RSVP(models.Model):
    class Status(models.TextChoices):
        YES = 'yes', 'Attending'
        LATE = 'late', 'Running Late'
        NO = 'no', 'Cannot attend'
        PENDING = 'pending', 'Pending'

    session = models.ForeignKey(Session, on_delete=models.CASCADE, related_name='rsvps')
    player = models.ForeignKey(User, on_delete=models.CASCADE, related_name='rsvps')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    responded_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['session', 'player'], name='unique_rsvp_per_session_player')
        ]

    def __str__(self):
        return f'{self.player} RSVP for {self.session}'


class AttendanceRecord(models.Model):
    class Status(models.TextChoices):
        PRESENT = 'present', 'Present'
        ABSENT = 'absent', 'Absent'
        LATE = 'late', 'Late'

    session = models.ForeignKey(Session, on_delete=models.CASCADE, related_name='attendance_records')
    player = models.ForeignKey(User, on_delete=models.CASCADE, related_name='attendance_records')
    status = models.CharField(max_length=16, choices=Status.choices)
    recorded_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='recorded_attendance',
    )
    recorded_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['session', 'player'],
                name='unique_attendance_record_per_session_player',
            )
        ]

    def __str__(self):
        return f'{self.player} attendance for {self.session}'


class PlayerGameStat(models.Model):
    club = models.ForeignKey('Club', on_delete=models.CASCADE, related_name='player_game_stats')
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='player_game_stats')
    session = models.ForeignKey(Session, on_delete=models.CASCADE, related_name='player_game_stats')
    player = models.ForeignKey(User, on_delete=models.CASCADE, related_name='game_stats')
    kills = models.PositiveIntegerField(default=0)
    assists = models.PositiveIntegerField(default=0)
    aces = models.PositiveIntegerField(default=0)
    blocks = models.PositiveIntegerField(default=0)
    digs = models.PositiveIntegerField(default=0)
    service_errors = models.PositiveIntegerField(default=0)
    attack_errors = models.PositiveIntegerField(default=0)
    reception_errors = models.PositiveIntegerField(default=0)
    notes = models.TextField(blank=True)
    recorded_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='recorded_game_stats',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-session__scheduled_at', 'player__first_name', 'player__last_name']
        constraints = [
            models.UniqueConstraint(
                fields=['session', 'player'],
                name='unique_game_stat_per_session_player',
            )
        ]
        indexes = [
            models.Index(fields=['club', 'team'], name='core_player_club_i_d3f55d_idx'),
            models.Index(fields=['player', '-updated_at'], name='core_player_player__b2a09b_idx'),
        ]

    def __str__(self):
        return f'{self.player} stats for {self.session}'


class AdminAuditLog(models.Model):
    club = models.ForeignKey('Club', on_delete=models.CASCADE, related_name='admin_audit_logs')
    actor = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='admin_audit_logs',
    )
    action = models.CharField(max_length=80)
    target_type = models.CharField(max_length=80, blank=True)
    target_id = models.PositiveIntegerField(null=True, blank=True)
    target_label = models.CharField(max_length=255, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['club', '-created_at'], name='core_admina_club_id_0150c4_idx'),
            models.Index(fields=['actor', '-created_at'], name='core_admina_actor_i_25ff80_idx'),
            models.Index(fields=['action'], name='core_admina_action_81b406_idx'),
        ]

    def __str__(self):
        actor = self.actor.get_full_name() or self.actor.username if self.actor else 'Unknown admin'
        return f'{actor} {self.action}'


class AuthToken(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='auth_tokens')
    key = models.CharField(max_length=64, unique=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        if not self.key:
            self.key = secrets.token_hex(32)
        return super().save(*args, **kwargs)

    def __str__(self):
        return f'Token for {self.user}'

# Create your models here.

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from core.models import (
    Announcement,
    AttendanceRecord,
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
    User,
)


PASSWORD = 'password123'


class Command(BaseCommand):
    help = 'Seed varsity demo data for The Volley Way backend.'

    def handle(self, *args, **options):
        Announcement.objects.filter(
            created_by__isnull=True,
            team__isnull=True,
            title__in=[
                'Spring Competition Packet Due',
                'Coach Planning Meeting',
            ],
        ).delete()
        Club.objects.filter(
            name__in=[
                'The Volley Way Legacy Club',
                'The Volley Way Demo Club',
                'Cedar Spike Club',
            ]
        ).delete()

        base_date = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
        for club_config in varsity_clubs():
            self.seed_club(club_config, base_date)

        self.stdout.write(self.style.SUCCESS('Varsity demo data seeded successfully.'))

    def seed_club(self, config, base_date):
        club, _ = Club.objects.update_or_create(name=config['name'])
        admins = [
            self.upsert_user(club, admin, User.Role.ADMIN, is_staff=True, is_superuser=True)
            for admin in config['admins']
        ]
        coaches = {
            coach['email']: self.upsert_user(club, coach, User.Role.COACH)
            for coach in config['coaches']
        }

        player_fields = [
            ('full_name', 'Full name'),
            ('email', 'Email address'),
            ('position', 'Playing position'),
            ('phone', 'Phone number'),
            ('address', 'Address'),
            ('emergency_contact', 'Emergency contact'),
            ('medical_forms', 'Medical forms'),
        ]
        coach_fields = [
            ('full_name', 'Full name'),
            ('email', 'Email address'),
            ('phone', 'Phone number'),
            ('address', 'Primary campus location'),
            ('assigned_teams', 'Assigned teams'),
        ]
        for role, fields in [(User.Role.PLAYER, player_fields), (User.Role.COACH, coach_fields)]:
            for key, label in fields:
                ProfileFieldRequirement.objects.update_or_create(
                    club=club,
                    role=role,
                    key=key,
                    defaults={'label': label, 'required': True},
                )

        all_seeded_players = []
        for team_index, team_config in enumerate(config['teams']):
            team, _ = Team.objects.update_or_create(
                club=club,
                name=team_config['name'],
                defaults={'age_group': team_config['age_group']},
            )
            team_coaches = [coaches[email] for email in team_config['coach_emails']]
            self.set_team_coaches(team, team_coaches)

            players = []
            for offset, player_config in enumerate(team_config['players'], start=1):
                player_number = team_index * 5 + offset
                player = self.upsert_user(
                    club,
                    {
                        **player_config,
                        'email': f'player{player_number:02d}@{config["domain"]}',
                        'username': f'{config["slug"]}.player{player_number:02d}',
                        'jersey_number': player_config.get('jersey_number', str(player_number)),
                        'phone': f'+961 {config["phone_prefix"]} {200 + player_number:03d} {300 + player_number:03d}',
                        'address': team_config['campus'],
                    },
                    User.Role.PLAYER,
                    position=player_config['position'],
                )
                players.append(player)
                all_seeded_players.append(player)
                EmergencyContact.objects.update_or_create(
                    user=player,
                    defaults={
                        'name': player_config['guardian'],
                        'relationship': 'Parent/guardian',
                        'phone': f'+961 {config["phone_prefix"]} {500 + player_number:03d} {600 + player_number:03d}',
                        'alternate_phone': f'+961 03 {700 + player_number:03d} {800 + player_number:03d}',
                        'notes': f'{player_config["guardian"]} is the primary contact for travel, medical, and match-day updates.',
                    },
                )

            self.set_team_players(team, players)
            self.cleanup_team_formations(team)
            self.seed_registrations(team, players)
            sessions = self.seed_sessions(team, team_config, team_coaches[0], base_date)
            self.seed_rsvps(sessions['future'], players)
            self.seed_attendance(sessions['past'], players, team_index, team_coaches[0])
            self.seed_game_stats(sessions['future'], players, team_index, team_coaches[0])
            self.seed_team_announcement(team, admins[0], team_config)

        User.objects.filter(club=club, role=User.Role.PLAYER).exclude(pk__in=[p.pk for p in all_seeded_players]).update(is_active=False)
        self.seed_club_announcements(club, admins[0], list(coaches.values()), config)

    def upsert_user(self, club, data, role, *, position='', is_staff=False, is_superuser=False):
        email = data['email']
        user, _ = User.objects.update_or_create(
            username=data.get('username', email),
            defaults={
                'club': club,
                'email': email,
                'first_name': data['first_name'],
                'last_name': data['last_name'],
                'role': role,
                'position': position,
                'jersey_number': data.get('jersey_number', '') if role == User.Role.PLAYER else '',
                'phone': data['phone'],
                'address': data['address'],
                'is_active': True,
                'is_staff': is_staff,
                'is_superuser': is_superuser,
            },
        )
        user.set_password(PASSWORD)
        user.save()
        return user

    def set_team_coaches(self, team, coaches):
        TeamAssignment.objects.filter(
            team=team,
            role=TeamAssignment.AssignmentRole.COACH,
        ).exclude(user__in=coaches).update(active=False)
        for coach in coaches:
            TeamAssignment.objects.update_or_create(
                user=coach,
                team=team,
                role=TeamAssignment.AssignmentRole.COACH,
                defaults={'active': True},
            )

    def set_team_players(self, team, players):
        TeamAssignment.objects.filter(
            team=team,
            role=TeamAssignment.AssignmentRole.PLAYER,
        ).exclude(user__in=players).update(active=False)
        for player in players:
            TeamAssignment.objects.update_or_create(
                user=player,
                team=team,
                role=TeamAssignment.AssignmentRole.PLAYER,
                defaults={'active': True},
            )

    def cleanup_team_formations(self, team):
        active_player_ids = set(
            TeamAssignment.objects.filter(
                team=team,
                role=TeamAssignment.AssignmentRole.PLAYER,
                active=True,
            ).values_list('user_id', flat=True)
        )

        for formation in TeamFormation.objects.filter(team=team).prefetch_related('slots'):
            formation.slots.exclude(player_id__in=active_player_ids).delete()
            if not formation.slots.exists():
                formation.delete()

    def seed_registrations(self, team, players):
        status_cycle = [
            (Registration.Status.COMPLETE, 4, 4, ''),
            (Registration.Status.COMPLETE, 4, 4, ''),
            (Registration.Status.INCOMPLETE, 2, 4, 'Medical clearance or competition waiver still missing.'),
            (Registration.Status.PENDING, 0, 4, 'Registration packet has not been started.'),
            (Registration.Status.COMPLETE, 4, 4, ''),
        ]
        for player, (status, completed, total, notes) in zip(players, status_cycle):
            Registration.objects.update_or_create(
                player=player,
                team=team,
                defaults={
                    'status': status,
                    'completed_documents': completed,
                    'total_documents': total,
                    'notes': notes,
                },
            )

    def seed_sessions(self, team, team_config, coach, base_date):
        current_time = timezone.localtime()
        completed_training_at = current_time - timedelta(hours=1)
        if completed_training_at < base_date:
            completed_training_at = current_time - timedelta(minutes=5)

        session_specs = [
            {
                'key': 'film-review',
                'title': f'{team.name} Film Review',
                'scheduled_at': base_date - timedelta(days=4) + timedelta(hours=team_config['past_hour']),
                'session_type': Session.SessionType.PRACTICE,
                'duration_minutes': 75,
                'location': team_config['film_location'],
                'description': f'Video review and rotation corrections for {team.name}.',
            },
            {
                'key': 'completed-training',
                'title': f'{team.name} Completed Training',
                'scheduled_at': completed_training_at,
                'session_type': Session.SessionType.PRACTICE,
                'duration_minutes': 90,
                'location': team_config['past_location'],
                'description': f'Completed varsity training block for {team.name}.',
            },
            {
                'key': 'next-training',
                'title': f'{team.name} Training',
                'scheduled_at': base_date + timedelta(days=team_config['future_day']) + timedelta(hours=team_config['future_hour']),
                'session_type': Session.SessionType.PRACTICE,
                'duration_minutes': 105,
                'location': team_config['future_location'],
                'description': team_config['description'],
            },
            {
                'key': 'match',
                'title': f'{team.name} vs {team_config["opponent"]}',
                'scheduled_at': base_date + timedelta(days=team_config['match_day']) + timedelta(hours=team_config['match_hour']),
                'session_type': Session.SessionType.MATCH,
                'duration_minutes': 150,
                'location': team_config['match_location'],
                'opponent': team_config['opponent'],
                'description': f'Varsity match preparation and lineup execution against {team_config["opponent"]}.',
            },
        ]

        past_sessions = []
        future_sessions = []
        for spec in session_specs:
            session, _ = Session.objects.update_or_create(
                team=team,
                title=spec['title'],
                defaults={
                    'scheduled_at': spec['scheduled_at'],
                    'session_type': spec['session_type'],
                    'duration_minutes': spec['duration_minutes'],
                    'location': spec['location'],
                    'opponent': spec.get('opponent', ''),
                    'description': spec['description'],
                    'created_by': coach,
                },
            )
            if spec['scheduled_at'] < timezone.now():
                past_sessions.append(session)
            else:
                future_sessions.append(session)
        return {'past': past_sessions, 'future': future_sessions}

    def seed_rsvps(self, sessions, players):
        statuses = [RSVP.Status.YES, RSVP.Status.YES, RSVP.Status.PENDING, RSVP.Status.LATE, RSVP.Status.YES]
        for session in sessions:
            for player, status in zip(players, statuses):
                RSVP.objects.update_or_create(
                    session=session,
                    player=player,
                    defaults={'status': status},
                )

    def seed_attendance(self, sessions, players, team_index, coach):
        if not sessions:
            return
        patterns = [
            [AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.ABSENT, AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.LATE, AttendanceRecord.Status.PRESENT],
            [AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.ABSENT, AttendanceRecord.Status.ABSENT, AttendanceRecord.Status.PRESENT, AttendanceRecord.Status.LATE],
        ]
        for session_index, session in enumerate(sessions):
            pattern = patterns[(team_index + session_index) % len(patterns)]
            for player, status in zip(players, pattern):
                AttendanceRecord.objects.update_or_create(
                    session=session,
                    player=player,
                    defaults={'status': status, 'recorded_by': coach},
                )

    def seed_game_stats(self, sessions, players, team_index, coach):
        stat_sessions = [
            session
            for session in sessions
            if session.session_type in {Session.SessionType.MATCH, Session.SessionType.FRIENDLY}
        ]
        if not stat_sessions:
            return

        patterns = [
            [
                {'kills': 2, 'assists': 24, 'aces': 1, 'blocks': 0, 'digs': 6, 'service_errors': 1, 'attack_errors': 0, 'reception_errors': 0},
                {'kills': 11, 'assists': 1, 'aces': 2, 'blocks': 1, 'digs': 9, 'service_errors': 1, 'attack_errors': 2, 'reception_errors': 1},
                {'kills': 0, 'assists': 3, 'aces': 1, 'blocks': 0, 'digs': 18, 'service_errors': 0, 'attack_errors': 0, 'reception_errors': 2},
                {'kills': 7, 'assists': 0, 'aces': 0, 'blocks': 4, 'digs': 3, 'service_errors': 1, 'attack_errors': 1, 'reception_errors': 0},
                {'kills': 9, 'assists': 1, 'aces': 1, 'blocks': 2, 'digs': 7, 'service_errors': 2, 'attack_errors': 2, 'reception_errors': 1},
            ],
            [
                {'kills': 3, 'assists': 21, 'aces': 2, 'blocks': 1, 'digs': 7, 'service_errors': 0, 'attack_errors': 1, 'reception_errors': 0},
                {'kills': 8, 'assists': 2, 'aces': 1, 'blocks': 2, 'digs': 10, 'service_errors': 1, 'attack_errors': 2, 'reception_errors': 1},
                {'kills': 1, 'assists': 4, 'aces': 0, 'blocks': 0, 'digs': 20, 'service_errors': 1, 'attack_errors': 0, 'reception_errors': 1},
                {'kills': 6, 'assists': 0, 'aces': 1, 'blocks': 5, 'digs': 4, 'service_errors': 0, 'attack_errors': 2, 'reception_errors': 0},
                {'kills': 10, 'assists': 1, 'aces': 2, 'blocks': 1, 'digs': 6, 'service_errors': 2, 'attack_errors': 3, 'reception_errors': 1},
            ],
        ]

        for session_index, session in enumerate(stat_sessions):
            pattern = patterns[(team_index + session_index) % len(patterns)]
            for player, stat_line in zip(players, pattern):
                PlayerGameStat.objects.update_or_create(
                    session=session,
                    player=player,
                    defaults={
                        'club': session.team.club,
                        'team': session.team,
                        'recorded_by': coach,
                        'notes': f'Demo stat line from {session.title}.',
                        **stat_line,
                    },
                )

    def seed_team_announcement(self, team, admin, team_config):
        announcement, _ = Announcement.objects.update_or_create(
            team=team,
            title=f'{team.name} weekly roster note',
            created_by=admin,
            defaults={
                'content': f'{team.name} players should review the upcoming schedule and confirm availability for {team_config["opponent"]}.',
                'priority': Announcement.Priority.NORMAL,
                'target_audience': Announcement.TargetAudience.TEAMS,
                'is_pinned': False,
            },
        )
        announcement.target_teams.set([team])
        announcement.target_coaches.clear()

    def seed_club_announcements(self, club, admin, coaches, config):
        pinned, _ = Announcement.objects.update_or_create(
            title=f'{club.name} competition packet deadline',
            created_by=admin,
            defaults={
                'team': None,
                'content': f'{club.name} athletes must complete competition packets and medical forms before Friday.',
                'priority': Announcement.Priority.URGENT,
                'target_audience': Announcement.TargetAudience.ALL,
                'is_pinned': True,
            },
        )
        pinned.target_teams.clear()
        pinned.target_coaches.clear()

        coach_note, _ = Announcement.objects.update_or_create(
            title=f'{club.name} coaching staff planning',
            created_by=admin,
            defaults={
                'team': None,
                'content': f'{club.name} coaches will review attendance trends, registration follow-up, and match logistics this week.',
                'priority': Announcement.Priority.IMPORTANT,
                'target_audience': Announcement.TargetAudience.COACHES,
                'is_pinned': False,
            },
        )
        coach_note.target_coaches.set(coaches)
        coach_note.target_teams.clear()


def varsity_clubs():
    return [
        {
            'name': 'AUB Varsity Team',
            'slug': 'aub',
            'domain': 'aubvarsity.demo',
            'phone_prefix': '71',
            'admins': [
                {
                    'email': 'youssef.admin@aubvarsity.demo',
                    'first_name': 'Youssef',
                    'last_name': 'Al Hajj Youness',
                    'phone': '+961 71 100 001',
                    'address': 'AUB Sports Administration',
                },
                {
                    'email': 'karim.admin@aubvarsity.demo',
                    'first_name': 'Karim',
                    'last_name': 'Abdallah',
                    'phone': '+961 71 100 002',
                    'address': 'AUB Sports Administration',
                },
            ],
            'coaches': [
                {'email': 'coach.david@aubvarsity.demo', 'first_name': 'David', 'last_name': 'Smith', 'phone': '+961 71 100 101', 'address': 'AUB Sports Center'},
                {'email': 'coach.maya@aubvarsity.demo', 'first_name': 'Maya', 'last_name': 'Haddad', 'phone': '+961 71 100 102', 'address': 'AUB Lower Campus Gym'},
                {'email': 'coach.rami@aubvarsity.demo', 'first_name': 'Rami', 'last_name': 'Nassar', 'phone': '+961 71 100 103', 'address': 'AUB Green Field Court'},
            ],
            'teams': aub_teams(),
        },
        {
            'name': 'LAU Varsity Team',
            'slug': 'lau',
            'domain': 'lauvarsity.demo',
            'phone_prefix': '76',
            'admins': [
                {
                    'email': 'elias.admin@lauvarsity.demo',
                    'first_name': 'Elias',
                    'last_name': 'El Khoury',
                    'phone': '+961 76 100 001',
                    'address': 'LAU Athletics Office',
                },
                {
                    'email': 'carl.admin@lauvarsity.demo',
                    'first_name': 'Carl',
                    'last_name': 'Wakim',
                    'phone': '+961 76 100 002',
                    'address': 'LAU Athletics Office',
                },
            ],
            'coaches': [
                {'email': 'coach.carla@lauvarsity.demo', 'first_name': 'Carla', 'last_name': 'Mansour', 'phone': '+961 76 100 101', 'address': 'LAU Byblos Court'},
                {'email': 'coach.omar@lauvarsity.demo', 'first_name': 'Omar', 'last_name': 'Haddad', 'phone': '+961 76 100 102', 'address': 'LAU Beirut Gym'},
                {'email': 'coach.nadine@lauvarsity.demo', 'first_name': 'Nadine', 'last_name': 'Khoury', 'phone': '+961 76 100 103', 'address': 'LAU Varsity Hall'},
            ],
            'teams': lau_teams(),
        },
    ]


def aub_teams():
    return [
        team_config(
            'AUB Men Varsity',
            'Men Varsity',
            ['coach.david@aubvarsity.demo', 'coach.rami@aubvarsity.demo'],
            'AUB Sports Center',
            'AUB Green Field Court',
            'AUB Sports Center',
            'AUB Lower Campus Gym',
            'USJ Wolves',
            2,
            6,
            5,
            15,
            17,
            aub_players()[0:5],
            'Serve receive, transition offense, and blocking discipline.',
        ),
        team_config(
            'AUB Women Varsity',
            'Women Varsity',
            ['coach.maya@aubvarsity.demo'],
            'AUB Lower Campus Gym',
            'AUB Sports Center',
            'AUB Lower Campus Gym',
            'AUB Green Field Court',
            'BAU Falcons',
            3,
            7,
            6,
            16,
            18,
            aub_players()[5:10],
            'Defensive shape, out-of-system setting, and side-out efficiency.',
        ),
        team_config(
            'AUB Junior Varsity',
            'Junior Varsity',
            ['coach.david@aubvarsity.demo'],
            'AUB Green Field Court',
            'AUB Lower Campus Gym',
            'AUB Green Field Court',
            'AUB Sports Center',
            'NDU Juniors',
            4,
            8,
            7,
            14,
            19,
            aub_players()[10:15],
            'First-contact control, serving zones, and match communication.',
        ),
    ]


def lau_teams():
    return [
        team_config(
            'LAU Men Varsity',
            'Men Varsity',
            ['coach.carla@lauvarsity.demo'],
            'LAU Byblos Court',
            'LAU Beirut Gym',
            'LAU Byblos Court',
            'LAU Varsity Hall',
            'AUST Eagles',
            2,
            9,
            5,
            18,
            16,
            lau_players()[0:5],
            'Transition defense, middle-tempo offense, and serve pressure.',
        ),
        team_config(
            'LAU Women Varsity',
            'Women Varsity',
            ['coach.omar@lauvarsity.demo', 'coach.nadine@lauvarsity.demo'],
            'LAU Beirut Gym',
            'LAU Varsity Hall',
            'LAU Beirut Gym',
            'LAU Byblos Court',
            'USEK Knights',
            3,
            10,
            6,
            17,
            15,
            lau_players()[5:10],
            'Rotation coverage, libero transition, and high-ball execution.',
        ),
        team_config(
            'LAU Junior Varsity',
            'Junior Varsity',
            ['coach.nadine@lauvarsity.demo'],
            'LAU Varsity Hall',
            'LAU Byblos Court',
            'LAU Varsity Hall',
            'LAU Beirut Gym',
            'Balamand Juniors',
            4,
            11,
            7,
            15,
            19,
            lau_players()[10:15],
            'Serving routines, blocking footwork, and competition readiness.',
        ),
    ]


def team_config(name, age_group, coach_emails, campus, past_location, future_location, match_location, opponent, future_day, future_hour, match_day, match_hour, past_hour, players, description):
    return {
        'name': name,
        'age_group': age_group,
        'coach_emails': coach_emails,
        'campus': campus,
        'past_location': past_location,
        'film_location': campus,
        'future_location': future_location,
        'match_location': match_location,
        'opponent': opponent,
        'future_day': future_day,
        'future_hour': future_hour,
        'match_day': match_day,
        'match_hour': match_hour,
        'past_hour': past_hour,
        'players': players,
        'description': description,
    }


def aub_players():
    return player_rows(
        [
            ('Tarek', 'Haddad', User.Position.SETTER, 'Mona Haddad'),
            ('Ziad', 'Farah', User.Position.OUTSIDE_HITTER, 'Nabil Farah'),
            ('Jad', 'Rahal', User.Position.LIBERO, 'Maya Rahal'),
            ('Sami', 'Baroud', User.Position.MIDDLE_BLOCKER, 'Mireille Baroud'),
            ('Omar', 'Nassar', User.Position.OPPOSITE, 'Rana Nassar'),
            ('Nour', 'Mansour', User.Position.SETTER, 'Hala Mansour'),
            ('Maya', 'Karam', User.Position.OUTSIDE_HITTER, 'Fadi Karam'),
            ('Leila', 'Khoury', User.Position.LIBERO, 'Dalia Khoury'),
            ('Lynn', 'Sfeir', User.Position.MIDDLE_BLOCKER, 'Joseph Sfeir'),
            ('Sara', 'Saab', User.Position.OPPOSITE, 'Rita Saab'),
            ('Carla', 'Kassis', User.Position.SETTER, 'Michel Kassis'),
            ('Karim', 'Sayegh', User.Position.OUTSIDE_HITTER, 'Salma Sayegh'),
            ('Dalia', 'Azar', User.Position.LIBERO, 'Tarek Azar'),
            ('Rayan', 'Daher', User.Position.MIDDLE_BLOCKER, 'Nadine Daher'),
            ('Mira', 'Atallah', User.Position.OPPOSITE, 'George Atallah'),
        ]
    )


def lau_players():
    return player_rows(
        [
            ('Anthony', 'Bassil', User.Position.SETTER, 'Rami Bassil'),
            ('Fadi', 'Nehme', User.Position.OUTSIDE_HITTER, 'Maya Nehme'),
            ('Joseph', 'Hobeika', User.Position.LIBERO, 'Carine Hobeika'),
            ('Mark', 'Younes', User.Position.MIDDLE_BLOCKER, 'Rita Younes'),
            ('Nadim', 'Harb', User.Position.OPPOSITE, 'Dina Harb'),
            ('Clara', 'Aoun', User.Position.SETTER, 'Elie Aoun'),
            ('Yasmina', 'Saleh', User.Position.OUTSIDE_HITTER, 'Lina Saleh'),
            ('Talia', 'Haddad', User.Position.LIBERO, 'Sami Haddad'),
            ('Hala', 'Khoury', User.Position.MIDDLE_BLOCKER, 'Noura Khoury'),
            ('Rima', 'Abi Aad', User.Position.OPPOSITE, 'Nabil Abi Aad'),
            ('Joanna', 'Ghosn', User.Position.SETTER, 'Paul Ghosn'),
            ('Charbel', 'Tannous', User.Position.OUTSIDE_HITTER, 'Mona Tannous'),
            ('Lara', 'Nassar', User.Position.LIBERO, 'Fouad Nassar'),
            ('George', 'Wakim', User.Position.MIDDLE_BLOCKER, 'Maya Wakim'),
            ('Perla', 'Mansour', User.Position.OPPOSITE, 'Nadim Mansour'),
        ]
    )


def player_rows(rows):
    return [
        {
            'first_name': first_name,
            'last_name': last_name,
            'position': position,
            'guardian': guardian,
        }
        for first_name, last_name, position, guardian in rows
    ]

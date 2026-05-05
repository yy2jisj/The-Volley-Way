import json
import os
from datetime import datetime, time, timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase
from django.utils import timezone

from core.models import (
    AdminAuditLog,
    Announcement,
    AttendanceRecord,
    AuthToken,
    Club,
    PlayerGameStat,
    RSVP,
    Registration,
    Session,
    Team,
    TeamAssignment,
    TeamFormation,
    TeamFormationSlot,
    User,
)


class KarimSprint2ApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.club = Club.objects.create(name='Karim Club')
        self.other_club = Club.objects.create(name='Other Club')

        self.admin = self.create_user('admin@karim.club', 'Admin User', User.Role.ADMIN, self.club)
        self.coach = self.create_user('coach@karim.club', 'Coach User', User.Role.COACH, self.club)
        self.player = self.create_user('player@karim.club', 'Player User', User.Role.PLAYER, self.club)
        self.player_two = self.create_user('second@karim.club', 'Second Player', User.Role.PLAYER, self.club)
        self.other_admin = self.create_user('admin@other.club', 'Other Admin', User.Role.ADMIN, self.other_club)
        self.other_coach = self.create_user('coach@other.club', 'Other Coach', User.Role.COACH, self.other_club)
        self.other_player = self.create_user('player@other.club', 'Other Player', User.Role.PLAYER, self.other_club)

        self.team = Team.objects.create(club=self.club, name='Team A', age_group='U16')
        self.other_team = Team.objects.create(club=self.other_club, name='Team A', age_group='U18')

        TeamAssignment.objects.create(
            user=self.coach,
            team=self.team,
            role=TeamAssignment.AssignmentRole.COACH,
        )
        for player in [self.player, self.player_two]:
            TeamAssignment.objects.create(
                user=player,
                team=self.team,
                role=TeamAssignment.AssignmentRole.PLAYER,
            )
        TeamAssignment.objects.create(
            user=self.other_coach,
            team=self.other_team,
            role=TeamAssignment.AssignmentRole.COACH,
        )
        TeamAssignment.objects.create(
            user=self.other_player,
            team=self.other_team,
            role=TeamAssignment.AssignmentRole.PLAYER,
        )

        now = timezone.now()
        self.upcoming_session = Session.objects.create(
            team=self.team,
            title='Team A Training',
            session_type=Session.SessionType.PRACTICE,
            scheduled_at=now + timedelta(days=2),
            duration_minutes=90,
            location='Main Gym',
            created_by=self.coach,
        )
        self.match_session = Session.objects.create(
            team=self.team,
            title='Match vs City Rivals',
            session_type=Session.SessionType.MATCH,
            scheduled_at=now + timedelta(days=4),
            duration_minutes=120,
            location='Sports Complex',
            opponent='City Rivals',
            created_by=self.coach,
        )
        self.past_session = Session.objects.create(
            team=self.team,
            title='Previous Training',
            session_type=Session.SessionType.PRACTICE,
            scheduled_at=now - timedelta(days=2),
            duration_minutes=90,
            location='Main Gym',
            created_by=self.coach,
        )
        self.second_past_session = Session.objects.create(
            team=self.team,
            title='Second Previous Training',
            session_type=Session.SessionType.PRACTICE,
            scheduled_at=now - timedelta(days=5),
            duration_minutes=90,
            location='Main Gym',
            created_by=self.coach,
        )
        Session.objects.create(
            team=self.other_team,
            title='Other Club Training',
            session_type=Session.SessionType.PRACTICE,
            scheduled_at=now + timedelta(days=3),
            duration_minutes=90,
            location='Other Gym',
            created_by=self.other_admin,
        )

        for session in [self.upcoming_session, self.match_session]:
            for player in [self.player, self.player_two]:
                RSVP.objects.create(session=session, player=player, status=RSVP.Status.PENDING)

        AttendanceRecord.objects.create(
            session=self.past_session,
            player=self.player,
            status=AttendanceRecord.Status.ABSENT,
            recorded_by=self.coach,
        )
        AttendanceRecord.objects.create(
            session=self.second_past_session,
            player=self.player,
            status=AttendanceRecord.Status.ABSENT,
            recorded_by=self.coach,
        )

        self.all_announcement = Announcement.objects.create(
            title='Club Broadcast',
            content='All members should see this.',
            target_audience=Announcement.TargetAudience.ALL,
            created_by=self.admin,
        )
        self.team_announcement = Announcement.objects.create(
            team=self.team,
            title='Team Broadcast',
            content='Team update.',
            target_audience=Announcement.TargetAudience.TEAMS,
            created_by=self.coach,
        )
        self.team_announcement.target_teams.set([self.team])
        self.coach_announcement = Announcement.objects.create(
            title='Coach Broadcast',
            content='Coach update.',
            target_audience=Announcement.TargetAudience.COACHES,
            created_by=self.admin,
        )
        self.coach_announcement.target_coaches.set([self.coach])
        other_announcement = Announcement.objects.create(
            team=self.other_team,
            title='Other Club Broadcast',
            content='Other club only.',
            target_audience=Announcement.TargetAudience.TEAMS,
            created_by=self.other_admin,
        )
        other_announcement.target_teams.set([self.other_team])

        Registration.objects.create(
            player=self.player,
            team=self.team,
            status=Registration.Status.INCOMPLETE,
            completed_documents=2,
            total_documents=4,
            notes='Missing medical form.',
        )
        Registration.objects.create(
            player=self.player_two,
            team=self.team,
            status=Registration.Status.PENDING,
            completed_documents=0,
            total_documents=4,
            notes='Waiting for documents.',
        )

    def create_user(self, email, full_name, role, club):
        first_name, last_name = full_name.split(' ', 1)
        user = User.objects.create(
            username=email,
            email=email,
            first_name=first_name,
            last_name=last_name,
            role=role,
            club=club,
        )
        user.set_password('password123')
        user.save()
        return user

    def auth_headers(self, user):
        token = AuthToken.objects.create(user=user)
        return {'HTTP_AUTHORIZATION': f'Bearer {token.key}'}

    def post_json(self, path, user, payload):
        return self.client.post(
            path,
            data=json.dumps(payload),
            content_type='application/json',
            **self.auth_headers(user),
        )

    def post_public_json(self, path, payload):
        return self.client.post(
            path,
            data=json.dumps(payload),
            content_type='application/json',
        )

    def patch_json(self, path, user, payload):
        return self.client.patch(
            path,
            data=json.dumps(payload),
            content_type='application/json',
            **self.auth_headers(user),
        )

    def put_json(self, path, user, payload):
        return self.client.put(
            path,
            data=json.dumps(payload),
            content_type='application/json',
            **self.auth_headers(user),
        )

    def session_payload(self, team, scheduled_at, *, title='Test Session', location='Test Court', duration_minutes=60):
        return {
            'team_id': team.id,
            'title': title,
            'session_type': Session.SessionType.PRACTICE,
            'scheduled_at': scheduled_at.isoformat(),
            'duration_minutes': duration_minutes,
            'location': location,
            'description': '',
        }

    def formation_payload(self, *, player_note='You start as setter.', other_note=''):
        return {
            'formation_type': TeamFormation.FormationType.FIVE_ONE,
            'slots': [
                {
                    'slot': 1,
                    'player_id': self.player.id,
                    'label': 'Setter',
                    'x': 50,
                    'y': 73,
                    'note': player_note,
                },
                {
                    'slot': 2,
                    'player_id': self.player_two.id,
                    'label': 'Outside',
                    'x': 78,
                    'y': 72,
                    'note': other_note,
                },
            ],
        }

    def test_v1_health_route_preserves_existing_api_patterns(self):
        old_response = self.client.get('/api/health/')
        versioned_response = self.client.get('/api/v1/health/')

        self.assertEqual(old_response.status_code, 200)
        self.assertEqual(versioned_response.status_code, 200)
        self.assertEqual(versioned_response.json()['status'], 'ok')

    def test_signup_allows_unique_club_name(self):
        response = self.post_public_json(
            '/api/auth/signup/',
            {
                'club_name': 'New Varsity Club',
                'full_name': 'New Admin',
                'email': 'new.admin@example.test',
                'password': 'StrongPass123!',
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(Club.objects.filter(name='New Varsity Club').exists())
        user = User.objects.get(email='new.admin@example.test')
        self.assertEqual(user.role, User.Role.ADMIN)
        self.assertEqual(user.club.name, 'New Varsity Club')

    def test_signup_rejects_duplicate_club_name_exact_case_and_spacing(self):
        expected_message = 'A club with this name already exists. Please choose a different club name.'
        duplicate_names = ['Karim Club', 'karim club', ' Karim Club ']

        for index, club_name in enumerate(duplicate_names):
            with self.subTest(club_name=club_name):
                response = self.post_public_json(
                    '/api/auth/signup/',
                    {
                        'club_name': club_name,
                        'full_name': f'Duplicate Admin {index}',
                        'email': f'duplicate{index}@example.test',
                        'password': 'StrongPass123!',
                    },
                )

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()['detail'], expected_message)

    def test_admin_user_detail_cannot_edit_other_club_user(self):
        response = self.patch_json(
            f'/api/admin/users/{self.other_player.id}/',
            self.admin,
            {
                'role': User.Role.PLAYER,
                'position': User.Position.SETTER,
                'coach_team_ids': [],
                'player_team_id': None,
            },
        )

        self.assertEqual(response.status_code, 404)
        self.other_player.refresh_from_db()
        self.assertEqual(self.other_player.club, self.other_club)

    def test_admin_user_detail_updates_player_jersey_number(self):
        response = self.patch_json(
            f'/api/admin/users/{self.player.id}/',
            self.admin,
            {
                'role': User.Role.PLAYER,
                'position': User.Position.SETTER,
                'jersey_number': '12',
                'coach_team_ids': [],
                'player_team_id': None,
            },
        )

        self.assertEqual(response.status_code, 200)
        self.player.refresh_from_db()
        self.assertEqual(self.player.jersey_number, '12')
        self.assertEqual(response.json()['user']['jersey_number'], '12')

    def test_jersey_number_must_be_numeric(self):
        response = self.patch_json(
            f'/api/admin/users/{self.player.id}/',
            self.admin,
            {
                'role': User.Role.PLAYER,
                'position': User.Position.SETTER,
                'jersey_number': 'A12',
                'coach_team_ids': [],
                'player_team_id': None,
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['detail'], 'Jersey number must be 1 to 3 digits.')

    def test_admin_user_detail_rejects_other_club_team_assignment(self):
        response = self.patch_json(
            f'/api/admin/users/{self.coach.id}/',
            self.admin,
            {
                'role': User.Role.COACH,
                'coach_team_ids': [self.other_team.id],
                'player_team_id': None,
                'position': '',
            },
        )

        self.assertEqual(response.status_code, 404)
        self.assertFalse(
            TeamAssignment.objects.filter(user=self.coach, team=self.other_team, active=True).exists()
        )

    def test_admin_actions_are_audited_and_scoped_to_club(self):
        other_log = AdminAuditLog.objects.create(
            club=self.other_club,
            actor=self.other_admin,
            action='team.created',
            target_type='Team',
            target_id=self.other_team.id,
            target_label=self.other_team.name,
        )
        create_response = self.post_json(
            '/api/admin/teams/',
            self.admin,
            {'name': 'Audit Team', 'age_group': 'U18'},
        )

        self.assertEqual(create_response.status_code, 201)
        created_team_id = create_response.json()['team']['id']
        log = AdminAuditLog.objects.get(club=self.club, action='team.created', target_id=created_team_id)
        self.assertEqual(log.actor, self.admin)
        self.assertEqual(log.target_type, 'Team')
        self.assertEqual(log.metadata['age_group'], 'U18')

        response = self.client.get('/api/admin/audit-logs/', **self.auth_headers(self.admin))
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['results'][0]['action'], 'team.created')
        self.assertEqual(payload['results'][0]['actor']['email'], self.admin.email)
        self.assertNotIn(other_log.target_label, json.dumps(payload))

    def test_audit_log_requires_admin_role(self):
        response = self.client.get('/api/admin/audit-logs/', **self.auth_headers(self.coach))

        self.assertEqual(response.status_code, 403)

    def test_team_roster_includes_player_attendance_stats(self):
        response = self.client.get(f'/api/teams/{self.team.id}/', **self.auth_headers(self.coach))

        self.assertEqual(response.status_code, 200)
        players = {player['email']: player for player in response.json()['players']}
        player_stats = players[self.player.email]['stats']
        second_player_stats = players[self.player_two.email]['stats']

        self.assertEqual(player_stats['total_recorded'], 2)
        self.assertEqual(player_stats['present'], 0)
        self.assertEqual(player_stats['late'], 0)
        self.assertEqual(player_stats['absent'], 2)
        self.assertEqual(player_stats['attendance_rate'], 0)
        self.assertEqual(second_player_stats['total_recorded'], 0)
        self.assertIsNone(second_player_stats['attendance_rate'])

    def test_coach_can_record_player_game_stats_for_team_matches(self):
        response = self.post_json(
            f'/api/teams/{self.team.id}/players/{self.player.id}/game-stats/',
            self.coach,
            {
                'session_id': self.match_session.id,
                'kills': 8,
                'assists': 2,
                'aces': 3,
                'blocks': 1,
                'digs': 7,
                'service_errors': 1,
                'attack_errors': 2,
                'reception_errors': 0,
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['stat_line']['kills'], 8)
        self.assertEqual(payload['game_stats']['matches_recorded'], 1)
        self.assertEqual(payload['game_stats']['digs'], 7)
        self.assertTrue(
            PlayerGameStat.objects.filter(
                team=self.team,
                session=self.match_session,
                player=self.player,
                recorded_by=self.coach,
            ).exists()
        )

        roster_response = self.client.get(f'/api/teams/{self.team.id}/', **self.auth_headers(self.coach))
        players = {player['email']: player for player in roster_response.json()['players']}
        self.assertEqual(players[self.player.email]['game_stats']['kills'], 8)
        self.assertEqual(players[self.player.email]['game_stats']['matches_recorded'], 1)
        self.assertTrue(roster_response.json()['stat_sessions'])

    def test_player_assistant_upcoming_sessions_are_club_scoped(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.player,
            {'question': 'What upcoming sessions do I have next week?'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'upcoming_sessions')
        titles = [item['title'] for item in payload['items']]
        self.assertIn('Team A Training', titles)
        self.assertIn('Match vs City Rivals', titles)
        self.assertNotIn('Other Club Training', titles)
        self.assertIn("I checked the schedule", payload['answer'])
        self.assertNotIn('Found ', payload['answer'])

    def test_coach_assistant_absence_threshold(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {'question': 'List players who exceeded 2 absences this month.'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'absence_threshold')
        self.assertEqual(payload['summary']['threshold'], 2)
        self.assertEqual(payload['items'][0]['player']['email'], self.player.email)
        self.assertEqual(payload['items'][0]['absence_count'], 2)

    def test_coach_assistant_session_logistics(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {'question': 'What are the match logistics for City Rivals?'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'session_logistics')
        self.assertEqual(payload['items'][0]['opponent'], 'City Rivals')
        self.assertEqual(payload['items'][0]['location'], 'Sports Complex')

    def test_assistant_greeting_returns_general_help(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'hello'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'general_help')
        self.assertEqual(payload['items'], [])
        self.assertEqual(payload['summary'], {})
        self.assertIn('Hi!', payload['answer'])
        self.assertNotIn('I checked the schedule', payload['answer'])

    @patch.dict(
        os.environ,
        {
            'GEMINI_API_KEY': 'test-key',
            'GEMINI_MODEL': 'gemini-2.5-flash',
            'GEMINI_ASSISTANT_ENABLED': '',
        },
    )
    @patch('api.assistant_parser._running_tests', return_value=False)
    @patch('api.assistant_parser._generate_gemini_json')
    def test_assistant_uses_gemini_parser_when_configured(self, mock_generate, _mock_running_tests):
        mock_generate.return_value = {
            'intent': 'session_logistics',
            'filters': {
                'location': 'Sports Complex',
                'team_id': self.other_team.id,
            },
        }

        response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {'question': 'Where is the City Rivals match?'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'session_logistics')
        self.assertEqual(payload['parser']['source'], 'gemini')
        self.assertEqual(payload['parser']['model'], 'gemini-2.5-flash')
        self.assertEqual(payload['items'][0]['location'], 'Sports Complex')
        self.assertNotIn('Other Club Training', [item['title'] for item in payload['items']])
        self.assertIn('City Rivals', payload['answer'])
        self.assertNotIn('Other Club Training', payload['answer'])
        mock_generate.assert_called_once()

    def test_admin_assistant_trends_and_coach_lookup(self):
        trend_response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'Show attendance trends across teams.'},
        )
        coach_response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'Which coaches have sessions scheduled next week?'},
        )
        top_coach_response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'Which coach has the most sessions next week?'},
        )

        self.assertEqual(trend_response.status_code, 200)
        self.assertEqual(trend_response.json()['intent'], 'attendance_trends')
        self.assertEqual(trend_response.json()['summary']['absent'], 2)
        self.assertEqual(coach_response.status_code, 200)
        self.assertEqual(coach_response.json()['intent'], 'coach_lookup')
        self.assertEqual(coach_response.json()['items'][0]['coach']['email'], self.coach.email)
        self.assertIn('sessions-per-coach', coach_response.json()['answer'])
        self.assertNotIn('Found ', coach_response.json()['answer'])
        self.assertEqual(top_coach_response.status_code, 200)
        top_payload = top_coach_response.json()
        self.assertEqual(top_payload['intent'], 'coach_lookup')
        self.assertEqual(top_payload['summary']['top_session_count'], 2)
        self.assertEqual(top_payload['items'][0]['coach']['email'], self.coach.email)
        self.assertIn('highest workload', top_payload['answer'])

    def test_player_assistant_specific_session_details_are_scoped(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.player,
            {'question': 'What is the duration of my next session?'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'session_logistics')
        self.assertTrue(payload['items'])
        self.assertEqual(payload['items'][0]['team']['id'], self.team.id)
        self.assertEqual(payload['items'][0]['duration_minutes'], 90)
        self.assertIn('90 minutes', payload['answer'])
        self.assertNotIn('Other Club Training', json.dumps(payload))

    def test_coach_assistant_attendance_rate_uses_assigned_teams_and_period(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {'question': 'What is my team attendance rate for the past 30 days?'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'attendance_trends')
        self.assertEqual({item['team']['id'] for item in payload['items']}, {self.team.id})
        self.assertEqual(payload['summary']['absent'], 2)
        self.assertNotIn(self.other_player.email, json.dumps(payload))

    def test_admin_assistant_registration_role_and_session_queries(self):
        Registration.objects.filter(player=self.player, team=self.team).update(
            status=Registration.Status.COMPLETE,
            completed_documents=4,
            total_documents=4,
        )

        coach_response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'Which users are coaches?'},
        )
        registration_response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'How many registrations are complete?'},
        )
        player_status_response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'What is Player User registration status?'},
        )
        sessions_response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'Show upcoming sessions by team.'},
        )

        self.assertEqual(coach_response.status_code, 200)
        coach_payload = coach_response.json()
        self.assertEqual(coach_payload['intent'], 'coach_lookup')
        self.assertEqual(coach_payload['items'][0]['coach']['email'], self.coach.email)
        self.assertIn('coach accounts', coach_payload['answer'])
        self.assertNotIn(self.other_coach.email, json.dumps(coach_payload))

        self.assertEqual(registration_response.status_code, 200)
        registration_payload = registration_response.json()
        self.assertEqual(registration_payload['intent'], 'registration_followup')
        self.assertEqual(registration_payload['summary']['status_counts']['complete'], 1)
        self.assertIn('1 complete registration', registration_payload['answer'])
        self.assertNotIn(self.other_player.email, json.dumps(registration_payload))

        self.assertEqual(player_status_response.status_code, 200)
        player_status_payload = player_status_response.json()
        self.assertEqual(player_status_payload['intent'], 'registration_followup')
        self.assertEqual(player_status_payload['items'][0]['player']['email'], self.player.email)
        self.assertEqual(player_status_payload['items'][0]['status'], Registration.Status.COMPLETE)
        self.assertIn('registration status records', player_status_payload['answer'])
        self.assertNotIn(self.other_player.email, json.dumps(player_status_payload))

        self.assertEqual(sessions_response.status_code, 200)
        sessions_payload = sessions_response.json()
        self.assertEqual(sessions_payload['intent'], 'club_sessions')
        self.assertTrue(sessions_payload['summary']['by_team'])
        self.assertEqual(sessions_payload['summary']['by_team'][0]['team']['id'], self.team.id)
        self.assertNotIn('Other Club Training', json.dumps(sessions_payload))

    def test_other_club_admin_assistant_does_not_return_first_club_data(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.other_admin,
            {'question': 'Show sessions per coach.'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'coach_lookup')
        self.assertEqual([item['coach']['email'] for item in payload['items']], [self.other_coach.email])
        self.assertNotIn(self.coach.email, json.dumps(payload))
        self.assertNotIn('Team A Training', json.dumps(payload))

    def test_assistant_coach_assignments_and_registration_followup_are_scoped(self):
        coach_assignment_response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {'question': 'Which teams am I assigned to?'},
        )
        admin_assignment_response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'Which teams does Coach User handle?'},
        )
        registration_response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {'question': 'Which players have pending registration?'},
        )

        self.assertEqual(coach_assignment_response.status_code, 200)
        self.assertEqual(coach_assignment_response.json()['intent'], 'coach_assignments')
        self.assertEqual(coach_assignment_response.json()['items'][0]['coach']['email'], self.coach.email)
        self.assertEqual(coach_assignment_response.json()['items'][0]['team_count'], 1)

        self.assertEqual(admin_assignment_response.status_code, 200)
        self.assertEqual(admin_assignment_response.json()['intent'], 'coach_assignments')
        self.assertEqual(admin_assignment_response.json()['items'][0]['coach']['email'], self.coach.email)
        self.assertNotIn(
            self.other_team.id,
            [team['id'] for item in admin_assignment_response.json()['items'] for team in item['teams']],
        )

        self.assertEqual(registration_response.status_code, 200)
        payload = registration_response.json()
        self.assertEqual(payload['intent'], 'registration_followup')
        self.assertEqual(payload['summary']['count'], 1)
        self.assertEqual(payload['items'][0]['status'], Registration.Status.PENDING)
        self.assertEqual({item['team']['id'] for item in payload['items']}, {self.team.id})
        self.assertIn('needing registration follow-up', payload['answer'])
        self.assertNotIn(self.other_player.email, json.dumps(payload))

    def test_player_assistant_private_and_admin_queries_are_refused(self):
        registration_response = self.post_json(
            '/api/assistant/query/',
            self.player,
            {'question': 'Which players have pending registration?'},
        )
        trend_response = self.post_json(
            '/api/assistant/query/',
            self.player,
            {'question': 'Show attendance trends across teams.'},
        )

        self.assertEqual(registration_response.status_code, 200)
        registration_payload = registration_response.json()
        self.assertEqual(registration_payload['intent'], 'registration_followup')
        self.assertTrue(registration_payload['summary']['access_denied'])
        self.assertEqual(registration_payload['items'], [])
        self.assertIn("I can't show that information", registration_payload['answer'])
        self.assertNotIn(self.player_two.email, json.dumps(registration_payload))

        self.assertEqual(trend_response.status_code, 200)
        trend_payload = trend_response.json()
        self.assertEqual(trend_payload['intent'], 'attendance_trends')
        self.assertTrue(trend_payload['summary']['access_denied'])
        self.assertEqual(trend_payload['items'], [])

    def test_player_assistant_can_show_only_own_registration_status(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.player,
            {'question': 'What is my registration status?'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'player_registration_status')
        self.assertEqual(payload['items'][0]['player']['email'], self.player.email)
        self.assertNotIn(self.player_two.email, json.dumps(payload))
        self.assertIn('your registration status', payload['answer'])

    def test_player_assistant_can_show_own_attendance_history(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.player,
            {'question': 'Show my attendance history.'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'attendance_history')
        self.assertEqual(payload['summary']['absent'], 2)
        self.assertEqual(len(payload['items']), 2)
        self.assertEqual({item['attendance_status'] for item in payload['items']}, {AttendanceRecord.Status.ABSENT})
        self.assertIn('your attendance history', payload['answer'])
        self.assertNotIn(self.player_two.email, json.dumps(payload))

    def test_player_assistant_can_show_announcements(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.player,
            {'question': 'Show my announcements.'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'announcement_lookup')
        self.assertTrue(payload['items'])
        self.assertIn('latest announcements visible to you', payload['answer'])
        self.assertIn('Team Broadcast', json.dumps(payload))
        self.assertNotIn('Coach Broadcast', json.dumps(payload))

    def test_player_assistant_can_show_own_formation_note(self):
        self.post_json(
            f'/api/team-formations/{self.team.id}/publish/',
            self.coach,
            self.formation_payload(other_note='Focus on blocking.'),
        )

        player_response = self.post_json(
            '/api/assistant/query/',
            self.player,
            {'question': 'Do I have a formation note?'},
        )
        other_player_response = self.post_json(
            '/api/assistant/query/',
            self.player_two,
            {'question': 'Do I have a formation note?'},
        )

        self.assertEqual(player_response.status_code, 200)
        player_payload = player_response.json()
        self.assertEqual(player_payload['intent'], 'formation_status')
        self.assertIn('You start as setter.', player_payload['answer'])
        self.assertNotIn('Focus on blocking.', json.dumps(player_payload))

        self.assertEqual(other_player_response.status_code, 200)
        other_player_payload = other_player_response.json()
        self.assertEqual(other_player_payload['intent'], 'formation_status')
        self.assertIn('Focus on blocking.', other_player_payload['answer'])
        self.assertNotIn('You start as setter.', json.dumps(other_player_payload))

    def test_assistant_missing_data_returns_safe_empty_response(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {
                'question': 'Do I have anything at Court 99?',
                'intent': 'session_logistics',
                'filters': {'location': 'Court 99'},
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'session_logistics')
        self.assertEqual(payload['items'], [])
        self.assertIn("couldn't find matching logistics", payload['answer'])

    def test_assistant_missing_gemini_key_uses_natural_deterministic_fallback(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.admin,
            {'question': 'Which teams does Coach User handle?'},
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['parser']['source'], 'deterministic')
        self.assertEqual(payload['intent'], 'coach_assignments')
        self.assertIn('According to your club records', payload['answer'])
        self.assertNotIn('Found assigned teams', payload['answer'])

    def test_assistant_can_draft_calendar_session_action(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {
                'question': 'Book Team A practice tomorrow at 6pm in Main Gym.',
                'intent': 'create_session',
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'create_session')
        self.assertEqual(payload['summary']['missing'], [])
        self.assertEqual(len(payload['actions']), 1)
        action = payload['actions'][0]
        self.assertEqual(action['type'], 'create_session')
        self.assertEqual(action['payload']['team_id'], self.team.id)
        self.assertEqual(action['payload']['session_type'], Session.SessionType.PRACTICE)
        self.assertEqual(action['payload']['location'], 'Main Gym')
        self.assertEqual(action['payload']['duration_minutes'], 90)
        scheduled_at = datetime.fromisoformat(action['payload']['scheduled_at'])
        self.assertEqual(scheduled_at.date(), timezone.localdate() + timedelta(days=1))
        self.assertEqual(scheduled_at.time(), time(18, 0))
        self.assertFalse(Session.objects.filter(title=action['payload']['title']).exists())

    def test_assistant_calendar_action_relative_date_overrides_parser_filter(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {
                'question': 'Book Team A practice tomorrow at 6pm in Main Gym.',
                'intent': 'create_session',
                'filters': {'start': timezone.localdate().isoformat()},
            },
        )

        self.assertEqual(response.status_code, 200)
        action = response.json()['actions'][0]
        scheduled_at = datetime.fromisoformat(action['payload']['scheduled_at'])
        self.assertEqual(scheduled_at.date(), timezone.localdate() + timedelta(days=1))

    def test_assistant_can_draft_announcement_action(self):
        response = self.post_json(
            '/api/assistant/query/',
            self.coach,
            {
                'question': 'Announce to Team A that practice starts 15 minutes early.',
                'intent': 'create_announcement',
            },
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['intent'], 'create_announcement')
        self.assertEqual(payload['summary']['missing'], [])
        self.assertEqual(len(payload['actions']), 1)
        action = payload['actions'][0]
        self.assertEqual(action['type'], 'create_announcement')
        self.assertEqual(action['payload']['target_audience'], Announcement.TargetAudience.TEAMS)
        self.assertEqual(action['payload']['team_ids'], [self.team.id])
        self.assertIn('practice starts 15 minutes early', action['payload']['content'])
        self.assertFalse(Announcement.objects.filter(content=action['payload']['content']).exists())

    def test_announcement_visibility_by_audience(self):
        player_response = self.client.get('/api/announcements/', **self.auth_headers(self.player))
        coach_response = self.client.get('/api/announcements/', **self.auth_headers(self.coach))
        admin_response = self.client.get('/api/announcements/', **self.auth_headers(self.admin))

        self.assertEqual(player_response.status_code, 200)
        player_titles = {item['title'] for item in player_response.json()['results']}
        self.assertEqual(player_titles, {'Club Broadcast', 'Team Broadcast'})

        coach_titles = {item['title'] for item in coach_response.json()['results']}
        self.assertEqual(coach_titles, {'Club Broadcast', 'Team Broadcast', 'Coach Broadcast'})

        admin_titles = {item['title'] for item in admin_response.json()['results']}
        self.assertIn('Club Broadcast', admin_titles)
        self.assertIn('Team Broadcast', admin_titles)
        self.assertIn('Coach Broadcast', admin_titles)
        self.assertNotIn('Other Club Broadcast', admin_titles)

    def test_admin_can_broadcast_to_selected_coaches(self):
        response = self.post_json(
            '/api/announcements/',
            self.admin,
            {
                'target_audience': 'coaches',
                'coach_ids': [self.coach.id],
                'title': 'Coach Only',
                'content': 'Coach target.',
                'priority': 'important',
            },
        )

        self.assertEqual(response.status_code, 201)
        payload = response.json()['announcement']
        self.assertEqual(payload['target_audience'], 'coaches')
        self.assertEqual(payload['target_coaches'][0]['email'], self.coach.email)

    def test_admin_can_pin_announcement_inside_own_club_only(self):
        response = self.patch_json(
            f'/api/announcements/{self.team_announcement.id}/pin/',
            self.admin,
            {'is_pinned': True},
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['announcement']['is_pinned'])
        self.team_announcement.refresh_from_db()
        self.assertTrue(self.team_announcement.is_pinned)

        other_announcement = Announcement.objects.filter(team=self.other_team).first()
        cross_response = self.patch_json(
            f'/api/announcements/{other_announcement.id}/pin/',
            self.admin,
            {'is_pinned': True},
        )

        self.assertEqual(cross_response.status_code, 404)

    def test_coach_can_broadcast_to_assigned_team_only(self):
        unassigned_team = Team.objects.create(club=self.club, name='Unassigned Team', age_group='U14')
        assigned_response = self.post_json(
            '/api/announcements/',
            self.coach,
            {
                'team_ids': [self.team.id],
                'title': 'Practice Reminder',
                'content': 'Bring water bottles.',
                'priority': 'important',
            },
        )
        unassigned_response = self.post_json(
            '/api/announcements/',
            self.coach,
            {
                'team_ids': [unassigned_team.id],
                'title': 'Unassigned Team Note',
                'content': 'This should not send.',
                'priority': 'normal',
            },
        )
        other_club_response = self.post_json(
            '/api/announcements/',
            self.coach,
            {
                'team_ids': [self.other_team.id],
                'title': 'Other Club Note',
                'content': 'This should not send.',
                'priority': 'normal',
            },
        )

        self.assertEqual(assigned_response.status_code, 201)
        payload = assigned_response.json()['announcement']
        self.assertEqual(payload['target_teams'][0]['id'], self.team.id)
        self.assertFalse(payload['is_session_update'])
        self.assertEqual(unassigned_response.status_code, 403)
        self.assertEqual(other_club_response.status_code, 404)

    def test_coach_can_save_formation_draft_for_assigned_team_only(self):
        unassigned_team = Team.objects.create(club=self.club, name='Unassigned Team', age_group='U15')

        response = self.put_json(
            f'/api/team-formations/{self.team.id}/',
            self.coach,
            self.formation_payload(),
        )
        unassigned_response = self.put_json(
            f'/api/team-formations/{unassigned_team.id}/',
            self.coach,
            self.formation_payload(),
        )
        cross_club_response = self.put_json(
            f'/api/team-formations/{self.other_team.id}/',
            self.coach,
            self.formation_payload(),
        )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload['draft']['status'], TeamFormation.Status.DRAFT)
        self.assertEqual(payload['draft']['formation_type'], TeamFormation.FormationType.FIVE_ONE)
        self.assertEqual(len(payload['draft']['slots']), 2)
        self.assertTrue(
            TeamFormation.objects.filter(team=self.team, status=TeamFormation.Status.DRAFT).exists()
        )
        self.assertEqual(TeamFormationSlot.objects.filter(formation__team=self.team).count(), 2)
        self.assertEqual(unassigned_response.status_code, 403)
        self.assertEqual(cross_club_response.status_code, 404)

    def test_formation_publish_creates_team_and_player_note_announcements(self):
        response = self.post_json(
            f'/api/team-formations/{self.team.id}/publish/',
            self.coach,
            self.formation_payload(),
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['published']['status'], TeamFormation.Status.PUBLISHED)
        self.assertTrue(
            Announcement.objects.filter(
                title='New team formation published',
                target_audience=Announcement.TargetAudience.TEAMS,
                target_teams=self.team,
            ).exists()
        )

        note_announcement = Announcement.objects.get(
            title='Formation note added',
            target_audience=Announcement.TargetAudience.PLAYERS,
        )
        self.assertEqual(list(note_announcement.target_players.all()), [self.player])

        player_response = self.client.get('/api/announcements/', **self.auth_headers(self.player))
        player_two_response = self.client.get('/api/announcements/', **self.auth_headers(self.player_two))

        self.assertEqual(player_response.status_code, 200)
        player_titles = {item['title'] for item in player_response.json()['results']}
        self.assertIn('New team formation published', player_titles)
        self.assertIn('Formation note added', player_titles)

        self.assertEqual(player_two_response.status_code, 200)
        player_two_titles = {item['title'] for item in player_two_response.json()['results']}
        self.assertIn('New team formation published', player_two_titles)
        self.assertNotIn('Formation note added', player_two_titles)

    def test_formation_access_is_view_only_for_players_and_admins(self):
        self.player.jersey_number = '7'
        self.player.save(update_fields=['jersey_number'])

        self.post_json(
            f'/api/team-formations/{self.team.id}/publish/',
            self.coach,
            self.formation_payload(other_note='Focus on blocking.'),
        )

        player_response = self.client.get(
            f'/api/team-formations/{self.team.id}/',
            **self.auth_headers(self.player),
        )
        player_edit_response = self.put_json(
            f'/api/team-formations/{self.team.id}/',
            self.player,
            self.formation_payload(),
        )
        admin_response = self.client.get(
            f'/api/team-formations/{self.team.id}/',
            **self.auth_headers(self.admin),
        )
        admin_edit_response = self.put_json(
            f'/api/team-formations/{self.team.id}/',
            self.admin,
            self.formation_payload(),
        )
        cross_club_response = self.client.get(
            f'/api/team-formations/{self.team.id}/',
            **self.auth_headers(self.other_admin),
        )

        self.assertEqual(player_response.status_code, 200)
        player_payload = player_response.json()
        self.assertFalse(player_payload['can_edit'])
        self.assertIsNone(player_payload['draft'])
        slots_by_player = {
            slot['player']['id']: slot
            for slot in player_payload['published']['slots']
        }
        self.assertEqual(slots_by_player[self.player.id]['note'], 'You start as setter.')
        self.assertEqual(slots_by_player[self.player.id]['player']['jersey_number'], '7')
        self.assertEqual(slots_by_player[self.player_two.id]['note'], '')
        self.assertTrue(slots_by_player[self.player_two.id]['has_note'])
        self.assertEqual(player_edit_response.status_code, 403)

        self.assertEqual(admin_response.status_code, 200)
        self.assertFalse(admin_response.json()['can_edit'])
        self.assertEqual(admin_response.json()['published']['status'], TeamFormation.Status.PUBLISHED)
        self.assertEqual(admin_edit_response.status_code, 403)
        self.assertEqual(cross_club_response.status_code, 404)

    def test_session_create_rejects_past_time_and_overlapping_session(self):
        past_response = self.post_json(
            '/api/sessions/',
            self.admin,
            {
                'team_id': self.team.id,
                'title': 'Past Session',
                'session_type': Session.SessionType.PRACTICE,
                'scheduled_at': (timezone.now() - timedelta(hours=1)).isoformat(),
                'duration_minutes': 60,
                'location': 'Main Gym',
                'description': '',
            },
        )
        conflict_response = self.post_json(
            '/api/sessions/',
            self.admin,
            {
                'team_id': self.team.id,
                'title': 'Overlapping Session',
                'session_type': Session.SessionType.PRACTICE,
                'scheduled_at': (self.upcoming_session.scheduled_at + timedelta(minutes=30)).isoformat(),
                'duration_minutes': 60,
                'location': 'Side Court',
                'description': '',
            },
        )

        self.assertEqual(past_response.status_code, 400)
        self.assertEqual(past_response.json()['code'], 'session_in_past')
        self.assertEqual(conflict_response.status_code, 409)
        self.assertEqual(conflict_response.json()['code'], 'scheduling_conflict')
        self.assertIn('team', conflict_response.json()['conflict']['reasons'])
        self.assertIn('this team already has a session', conflict_response.json()['detail'])

    def test_session_conflict_detects_same_coach_without_same_team_or_location(self):
        team_b = Team.objects.create(club=self.club, name='Team B', age_group='U17')
        TeamAssignment.objects.create(
            user=self.coach,
            team=team_b,
            role=TeamAssignment.AssignmentRole.COACH,
        )

        response = self.post_json(
            '/api/sessions/',
            self.admin,
            self.session_payload(
                team_b,
                self.upcoming_session.scheduled_at + timedelta(minutes=15),
                title='Coach Overlap',
                location='Side Court',
            ),
        )

        self.assertEqual(response.status_code, 409)
        payload = response.json()
        self.assertEqual(payload['code'], 'scheduling_conflict')
        self.assertEqual(payload['conflict']['reasons'], ['coach'])
        self.assertIn('this coach already has another session', payload['detail'])
        self.assertFalse(Session.objects.filter(title='Coach Overlap').exists())
        self.assertFalse(Announcement.objects.filter(title='New session scheduled', target_teams=team_b).exists())

    def test_session_conflict_detects_same_location_without_same_team_or_coach(self):
        team_b = Team.objects.create(club=self.club, name='Team B', age_group='U17')
        coach_b = self.create_user('coachb@karim.club', 'Coach Two', User.Role.COACH, self.club)
        TeamAssignment.objects.create(
            user=coach_b,
            team=team_b,
            role=TeamAssignment.AssignmentRole.COACH,
        )

        response = self.post_json(
            '/api/sessions/',
            self.admin,
            self.session_payload(
                team_b,
                self.upcoming_session.scheduled_at + timedelta(minutes=15),
                title='Location Overlap',
                location=self.upcoming_session.location,
            ),
        )

        self.assertEqual(response.status_code, 409)
        payload = response.json()
        self.assertEqual(payload['code'], 'scheduling_conflict')
        self.assertEqual(payload['conflict']['reasons'], ['location'])
        self.assertIn('this location is already booked', payload['detail'])
        self.assertFalse(Session.objects.filter(title='Location Overlap').exists())

    def test_overlapping_session_without_shared_team_coach_or_location_is_allowed(self):
        team_b = Team.objects.create(club=self.club, name='Team B', age_group='U17')
        coach_b = self.create_user('coachb@karim.club', 'Coach Two', User.Role.COACH, self.club)
        TeamAssignment.objects.create(
            user=coach_b,
            team=team_b,
            role=TeamAssignment.AssignmentRole.COACH,
        )

        response = self.post_json(
            '/api/sessions/',
            self.admin,
            self.session_payload(
                team_b,
                self.upcoming_session.scheduled_at + timedelta(minutes=15),
                title='Allowed Overlap',
                location='Side Court',
            ),
        )

        self.assertEqual(response.status_code, 201)
        session = Session.objects.get(title='Allowed Overlap')
        self.assertEqual(session.team, team_b)
        self.assertTrue(
            Announcement.objects.filter(
                team=team_b,
                title='New session scheduled',
                target_teams=team_b,
            ).exists()
        )

    def test_cross_club_sessions_do_not_conflict_and_create_auto_announcement(self):
        response = self.post_json(
            '/api/sessions/',
            self.other_admin,
            {
                'team_id': self.other_team.id,
                'title': 'Other Club Same Time',
                'session_type': Session.SessionType.PRACTICE,
                'scheduled_at': self.upcoming_session.scheduled_at.isoformat(),
                'duration_minutes': 60,
                'location': self.upcoming_session.location,
                'description': '',
            },
        )

        self.assertEqual(response.status_code, 201)
        session_id = response.json()['session']['id']
        self.assertTrue(
            Announcement.objects.filter(
                team=self.other_team,
                title='New session scheduled',
                target_teams=self.other_team,
            ).exists()
        )
        self.assertEqual(Session.objects.get(pk=session_id).team.club, self.other_club)

    def test_session_update_ignores_self_for_conflict_detection(self):
        response = self.patch_json(
            f'/api/sessions/{self.upcoming_session.id}/',
            self.admin,
            {
                'title': self.upcoming_session.title,
                'session_type': self.upcoming_session.session_type,
                'scheduled_at': self.upcoming_session.scheduled_at.isoformat(),
                'duration_minutes': self.upcoming_session.duration_minutes,
                'location': self.upcoming_session.location,
                'opponent': '',
                'description': 'Updated notes only.',
            },
        )

        self.assertEqual(response.status_code, 200)
        self.upcoming_session.refresh_from_db()
        self.assertEqual(self.upcoming_session.description, 'Updated notes only.')

    def test_session_update_rejects_past_time_and_creates_update_announcement(self):
        editable_session = Session.objects.create(
            team=self.team,
            title='Editable Session',
            session_type=Session.SessionType.PRACTICE,
            scheduled_at=timezone.now() + timedelta(days=9),
            duration_minutes=75,
            location='Training Court',
            created_by=self.admin,
        )

        past_response = self.patch_json(
            f'/api/sessions/{editable_session.id}/',
            self.admin,
            {
                'title': editable_session.title,
                'session_type': editable_session.session_type,
                'scheduled_at': (timezone.now() - timedelta(minutes=5)).isoformat(),
                'duration_minutes': editable_session.duration_minutes,
                'location': editable_session.location,
                'opponent': '',
                'description': '',
            },
        )
        update_response = self.patch_json(
            f'/api/sessions/{editable_session.id}/',
            self.admin,
            {
                'title': editable_session.title,
                'session_type': editable_session.session_type,
                'scheduled_at': editable_session.scheduled_at.isoformat(),
                'duration_minutes': editable_session.duration_minutes,
                'location': 'Updated Training Court',
                'opponent': '',
                'description': 'Bring resistance bands.',
            },
        )

        self.assertEqual(past_response.status_code, 400)
        self.assertEqual(past_response.json()['code'], 'session_in_past')
        self.assertEqual(update_response.status_code, 200)
        self.assertTrue(
            Announcement.objects.filter(
                team=self.team,
                title='Session updated',
                target_teams=self.team,
            ).exists()
        )

    def test_coach_session_update_creates_badged_announcement_and_failed_update_does_not(self):
        before_count = Announcement.objects.filter(title='Session updated', target_teams=self.team).count()
        failed_response = self.patch_json(
            f'/api/sessions/{self.upcoming_session.id}/',
            self.coach,
            {
                'title': self.upcoming_session.title,
                'session_type': self.upcoming_session.session_type,
                'scheduled_at': (timezone.now() - timedelta(minutes=10)).isoformat(),
                'duration_minutes': self.upcoming_session.duration_minutes,
                'location': self.upcoming_session.location,
                'opponent': '',
                'description': self.upcoming_session.description,
            },
        )

        self.assertEqual(failed_response.status_code, 400)
        self.assertEqual(
            Announcement.objects.filter(title='Session updated', target_teams=self.team).count(),
            before_count,
        )

        update_response = self.patch_json(
            f'/api/sessions/{self.upcoming_session.id}/',
            self.coach,
            {
                'title': self.upcoming_session.title,
                'session_type': self.upcoming_session.session_type,
                'scheduled_at': self.upcoming_session.scheduled_at.isoformat(),
                'duration_minutes': self.upcoming_session.duration_minutes,
                'location': 'Updated Court',
                'opponent': '',
                'description': 'Coach updated logistics.',
            },
        )

        self.assertEqual(update_response.status_code, 200)
        player_announcements = self.client.get('/api/announcements/', **self.auth_headers(self.player))
        update_items = [
            item
            for item in player_announcements.json()['results']
            if item['title'] == 'Session updated'
        ]
        self.assertTrue(update_items)
        self.assertTrue(update_items[0]['is_session_update'])
        self.assertEqual(update_items[0]['target_teams'][0]['id'], self.team.id)

    def test_dashboard_summary_pending_attendance_and_cross_club_scope(self):
        response = self.client.get('/api/dashboard/summary/', **self.auth_headers(self.coach))
        admin_response = self.client.get('/api/dashboard/summary/', **self.auth_headers(self.admin))

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        session_titles = [item['title'] for item in payload['upcoming_sessions']]
        self.assertIn('Team A Training', session_titles)
        self.assertNotIn('Other Club Training', session_titles)
        self.assertTrue(payload['pending_attendance_submissions'])
        self.assertEqual(payload['pending_attendance_submissions'][0]['missing_count'], 1)

        self.assertEqual(admin_response.status_code, 200)
        registration_summary = admin_response.json()['weekly_registration_summary']
        self.assertEqual(registration_summary['incomplete'], 1)
        self.assertEqual(registration_summary['pending'], 1)
        self.assertEqual(registration_summary['follow_up_total'], 2)
        self.assertEqual(registration_summary['weekly_follow_up_by_team'][0]['team']['id'], self.team.id)

    def test_coach_dashboard_weekly_attendance_summary_includes_patterns(self):
        local_now = timezone.localtime()
        week_start_date = local_now.date() - timedelta(days=local_now.weekday())
        week_start = timezone.make_aware(
            datetime.combine(week_start_date, time.min),
            timezone.get_current_timezone(),
        )
        scheduled_at = max(week_start + timedelta(minutes=1), timezone.now() - timedelta(minutes=5))
        if scheduled_at >= timezone.now():
            scheduled_at = timezone.now() - timedelta(seconds=1)

        current_week_session = Session.objects.create(
            team=self.team,
            title='Current Week Attendance',
            session_type=Session.SessionType.PRACTICE,
            scheduled_at=scheduled_at,
            duration_minutes=90,
            location='Main Gym',
            created_by=self.coach,
        )
        AttendanceRecord.objects.create(
            session=current_week_session,
            player=self.player,
            status=AttendanceRecord.Status.ABSENT,
            recorded_by=self.coach,
        )
        AttendanceRecord.objects.create(
            session=current_week_session,
            player=self.player_two,
            status=AttendanceRecord.Status.PRESENT,
            recorded_by=self.coach,
        )

        response = self.client.get('/api/dashboard/summary/', **self.auth_headers(self.coach))

        self.assertEqual(response.status_code, 200)
        summary = response.json()['weekly_attendance_summary']
        self.assertIsNotNone(summary)
        self.assertIn('insight', summary)
        self.assertTrue(summary['insight'])
        self.assertEqual(summary['low_attendance_threshold'], 0.8)
        self.assertTrue(summary['low_attendance_teams'])
        self.assertEqual({item['team']['id'] for item in summary['low_attendance_teams']}, {self.team.id})
        self.assertNotIn(self.other_team.id, {item['team']['id'] for item in summary['team_breakdown']})

    def test_login_rate_limit(self):
        for index in range(6):
            response = self.client.post(
                '/api/auth/login/',
                data=json.dumps({'email': self.admin.email, 'password': 'wrong'}),
                content_type='application/json',
                REMOTE_ADDR='10.0.0.1',
            )

        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()['code'], 'rate_limited')

    def test_assistant_rate_limit(self):
        last_response = None
        for index in range(21):
            last_response = self.post_json(
                '/api/assistant/query/',
                self.player,
                {'question': f'What upcoming sessions do I have next week? {index}'},
            )

        self.assertEqual(last_response.status_code, 429)
        self.assertEqual(last_response.json()['code'], 'rate_limited')

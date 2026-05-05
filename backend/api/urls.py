from django.urls import path

from . import views


urlpatterns = [
    path('health/', views.health_check, name='health-check'),
    path('auth/signup/', views.signup_view, name='signup'),
    path('auth/login/', views.login_view, name='login'),
    path('auth/logout/', views.logout_view, name='logout'),
    path('auth/change-password/', views.change_password_view, name='change-password'),
    path('auth/me/', views.me_view, name='me'),
    path('dashboard/summary/', views.dashboard_summary_view, name='dashboard-summary'),
    path('assistant/query/', views.assistant_query_view, name='assistant-query'),
    path('announcements/', views.announcements_view, name='announcements'),
    path(
        'announcements/<int:announcement_id>/pin/',
        views.announcement_pin_view,
        name='announcement-pin',
    ),
    path('teams/', views.teams_view, name='teams'),
    path('teams/<int:team_id>/', views.team_detail_view, name='team-detail'),
    path(
        'teams/<int:team_id>/players/<int:player_id>/game-stats/',
        views.team_player_game_stats_view,
        name='team-player-game-stats',
    ),
    path('team-formations/<int:team_id>/', views.team_formation_detail_view, name='team-formation-detail'),
    path(
        'team-formations/<int:team_id>/publish/',
        views.team_formation_publish_view,
        name='team-formation-publish',
    ),
    path('sessions/', views.sessions_view, name='sessions'),
    path('sessions/<int:session_id>/', views.session_detail_view, name='session-detail'),
    path(
        'sessions/<int:session_id>/attendance/',
        views.session_attendance_view,
        name='session-attendance',
    ),
    path('sessions/<int:session_id>/rsvp/', views.session_rsvp_view, name='session-rsvp'),
    path(
        'sessions/<int:session_id>/responses/',
        views.session_responses_view,
        name='session-responses',
    ),
    path('attendance/me/history/', views.attendance_history_view, name='attendance-history'),
    path('registrations/me/', views.player_registrations_view, name='player-registrations'),
    path('registrations/coach/', views.coach_registrations_view, name='coach-registrations'),
    path('profile/me/', views.profile_view, name='profile-me'),
    path('admin/audit-logs/', views.admin_audit_logs_view, name='admin-audit-logs'),
    path('admin/teams/', views.admin_teams_view, name='admin-teams'),
    path(
        'admin/teams/<int:team_id>/players/',
        views.admin_team_players_view,
        name='admin-team-players',
    ),
    path(
        'admin/teams/<int:team_id>/players/<int:player_id>/',
        views.admin_team_player_detail_view,
        name='admin-team-player-detail',
    ),
    path('admin/registrations/', views.admin_registrations_view, name='admin-registrations'),
    path(
        'admin/registrations/<int:registration_id>/',
        views.admin_registration_detail_view,
        name='admin-registration-detail',
    ),
    path('admin/users/', views.admin_users_view, name='admin-users'),
    path(
        'admin/users/<int:user_id>/',
        views.admin_user_detail_view,
        name='admin-user-detail',
    ),
    path(
        'admin/users/<int:user_id>/status/',
        views.admin_user_status_view,
        name='admin-user-status',
    ),
    path('admin/users/<int:user_id>/role/', views.admin_user_role_view, name='admin-user-role'),
    path('admin/users/<int:user_id>/teams/', views.admin_user_teams_view, name='admin-user-teams'),
    path('admin/profile-fields/', views.admin_profile_fields_view, name='admin-profile-fields'),
]

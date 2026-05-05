from django.contrib import admin

from .models import (
    AttendanceRecord,
    AuthToken,
    EmergencyContact,
    ProfileFieldRequirement,
    PlayerGameStat,
    Registration,
    RSVP,
    Session,
    Team,
    TeamAssignment,
    User,
)


admin.site.register(User)
admin.site.register(Team)
admin.site.register(TeamAssignment)
admin.site.register(EmergencyContact)
admin.site.register(ProfileFieldRequirement)
admin.site.register(Registration)
admin.site.register(Session)
admin.site.register(RSVP)
admin.site.register(AttendanceRecord)
admin.site.register(PlayerGameStat)
admin.site.register(AuthToken)

# Register your models here.

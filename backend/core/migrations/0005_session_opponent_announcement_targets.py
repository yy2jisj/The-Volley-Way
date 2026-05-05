from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def migrate_announcement_targets(apps, schema_editor):
    Announcement = apps.get_model('core', 'Announcement')

    for announcement in Announcement.objects.all():
        if announcement.team_id:
            announcement.target_audience = 'teams'
            announcement.save(update_fields=['target_audience'])
            announcement.target_teams.add(announcement.team)
        else:
            announcement.target_audience = 'all'
            announcement.save(update_fields=['target_audience'])


def reverse_announcement_targets(apps, schema_editor):
    Announcement = apps.get_model('core', 'Announcement')

    for announcement in Announcement.objects.all():
        first_team = announcement.target_teams.first()
        if first_team:
            announcement.team_id = first_team.id
            announcement.save(update_fields=['team'])


class Migration(migrations.Migration):

    replaces = [('core', '0005_karim_sprint2')]

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('core', '0004_multiclub_tenancy'),
    ]

    operations = [
        migrations.AddField(
            model_name='session',
            name='opponent',
            field=models.CharField(blank=True, max_length=120),
        ),
        migrations.AlterField(
            model_name='announcement',
            name='team',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='announcements',
                to='core.team',
            ),
        ),
        migrations.AddField(
            model_name='announcement',
            name='target_audience',
            field=models.CharField(
                choices=[
                    ('all', 'All members'),
                    ('teams', 'Selected teams'),
                    ('coaches', 'Selected coaches'),
                ],
                default='teams',
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name='announcement',
            name='target_coaches',
            field=models.ManyToManyField(
                blank=True,
                related_name='targeted_announcements',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name='announcement',
            name='target_teams',
            field=models.ManyToManyField(
                blank=True,
                related_name='targeted_announcements',
                to='core.team',
            ),
        ),
        migrations.RunPython(migrate_announcement_targets, reverse_announcement_targets),
    ]

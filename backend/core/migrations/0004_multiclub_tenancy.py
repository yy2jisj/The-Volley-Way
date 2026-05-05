from django.db import migrations, models
import django.db.models.deletion


def assign_legacy_club(apps, schema_editor):
    Club = apps.get_model('core', 'Club')
    User = apps.get_model('core', 'User')
    Team = apps.get_model('core', 'Team')
    ProfileFieldRequirement = apps.get_model('core', 'ProfileFieldRequirement')

    if not (
        User.objects.filter(club__isnull=True).exists()
        or Team.objects.filter(club__isnull=True).exists()
        or ProfileFieldRequirement.objects.filter(club__isnull=True).exists()
    ):
        return

    legacy_club, _ = Club.objects.get_or_create(name='The Volley Way Demo Club')

    User.objects.filter(club__isnull=True).update(club=legacy_club)
    Team.objects.filter(club__isnull=True).update(club=legacy_club)
    ProfileFieldRequirement.objects.filter(club__isnull=True).update(club=legacy_club)


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0003_rsvp_late'),
    ]

    operations = [
        migrations.CreateModel(
            name='Club',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=160, unique=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
            ],
        ),
        migrations.AddField(
            model_name='profilefieldrequirement',
            name='club',
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='profile_field_requirements',
                to='core.club',
            ),
        ),
        migrations.AddField(
            model_name='team',
            name='club',
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='teams',
                to='core.club',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='club',
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='users',
                to='core.club',
            ),
        ),
        migrations.RunPython(assign_legacy_club, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='profilefieldrequirement',
            name='club',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name='profile_field_requirements',
                to='core.club',
            ),
        ),
        migrations.AlterField(
            model_name='team',
            name='club',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name='teams',
                to='core.club',
            ),
        ),
        migrations.AlterField(
            model_name='team',
            name='name',
            field=models.CharField(max_length=100),
        ),
        migrations.AlterField(
            model_name='user',
            name='club',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name='users',
                to='core.club',
            ),
        ),
        migrations.RemoveConstraint(
            model_name='profilefieldrequirement',
            name='unique_required_field_for_role',
        ),
        migrations.AddConstraint(
            model_name='profilefieldrequirement',
            constraint=models.UniqueConstraint(
                fields=('club', 'role', 'key'),
                name='unique_required_field_for_role_per_club',
            ),
        ),
        migrations.AddConstraint(
            model_name='team',
            constraint=models.UniqueConstraint(
                fields=('club', 'name'),
                name='unique_team_name_per_club',
            ),
        ),
    ]

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('core', '0003_rsvp_late'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='position',
            field=models.CharField(
                blank=True,
                choices=[
                    ('setter', 'Setter'),
                    ('outside_hitter', 'Outside Hitter'),
                    ('opposite', 'Opposite'),
                    ('middle_blocker', 'Middle Blocker'),
                    ('libero', 'Libero'),
                ],
                max_length=32,
            ),
        ),
    ]

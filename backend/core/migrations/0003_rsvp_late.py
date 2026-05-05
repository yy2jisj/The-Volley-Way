from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0002_announcement'),
    ]

    operations = [
        migrations.AlterField(
            model_name='rsvp',
            name='status',
            field=models.CharField(
                choices=[
                    ('yes', 'Attending'),
                    ('late', 'Running Late'),
                    ('no', 'Cannot attend'),
                    ('pending', 'Pending'),
                ],
                default='pending',
                max_length=16,
            ),
        ),
    ]

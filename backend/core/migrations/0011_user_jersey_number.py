from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0010_playergamestat'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='jersey_number',
            field=models.CharField(blank=True, max_length=8),
        ),
    ]

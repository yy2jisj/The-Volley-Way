from django.db import migrations


def ensure_user_position_column(apps, schema_editor):
    User = apps.get_model('core', 'User')
    table_name = User._meta.db_table

    with schema_editor.connection.cursor() as cursor:
        columns = {
            column.name
            for column in schema_editor.connection.introspection.get_table_description(
                cursor,
                table_name,
            )
        }

    if 'position' in columns:
        return

    schema_editor.add_field(User, User._meta.get_field('position'))


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0006_merge_position_and_club_insights'),
    ]

    operations = [
        migrations.RunPython(ensure_user_position_column, migrations.RunPython.noop),
    ]

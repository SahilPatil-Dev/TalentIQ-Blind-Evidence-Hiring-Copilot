from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("evaluations", "0002_governance"),
    ]

    operations = [
        migrations.CreateModel(
            name="AiUsage",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("day", models.DateField(unique=True)),
                ("calls", models.PositiveIntegerField(default=0)),
                ("tokens", models.PositiveIntegerField(default=0)),
            ],
        ),
    ]

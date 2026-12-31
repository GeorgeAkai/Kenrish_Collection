import re
from decimal import Decimal

from django.db import migrations

# The salon's rates for commission workers: hairdressing 50%; haircuts, dreadlocks and nails 40%.
# Matched on the service name, only where no rate is set yet. Anything else stays without commission
# until the admin sets a rate on the Services page.
RULES = [
    (re.compile(r'hair\s*dress', re.I), Decimal('50')),
    (re.compile(r'cut|dread|\blocs?\b|nail|stick\s*on|manicure|pedicure', re.I), Decimal('40')),
]


def set_rates(apps, schema_editor):
    Service = apps.get_model('app1', 'Service')
    for service in Service.objects.filter(commission_rate__isnull=True):
        for pattern, rate in RULES:
            if pattern.search(service.name):
                service.commission_rate = rate
                service.save(update_fields=['commission_rate'])
                break


class Migration(migrations.Migration):

    dependencies = [
        ('app1', '0054_commission'),
    ]

    operations = [
        migrations.RunPython(set_rates, migrations.RunPython.noop),
    ]

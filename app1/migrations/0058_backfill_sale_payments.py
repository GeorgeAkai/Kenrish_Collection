from django.db import migrations


def backfill(apps, schema_editor):
    """Every sale recorded before installments existed was paid in full on the day: give each one a single
    payment for its total and hang its existing revenue row on that payment. No revenue is created or removed."""
    Sale = apps.get_model('app1', 'Sale')
    SalePayment = apps.get_model('app1', 'SalePayment')
    CashFlow = apps.get_model('app1', 'CashFlow')
    for sale in Sale.objects.all().iterator():
        payment = SalePayment.objects.create(
            sale=sale, amount=sale.total_amount, method=sale.payment_method,
            paid_at=sale.created_at, created_by_id=sale.created_by_id,
        )
        # Normally exactly one row; link the first so revenue stays one-for-one with payments.
        row = CashFlow.objects.filter(reference_sale=sale, reference_sale_payment__isnull=True).order_by('id').first()
        if row:
            row.reference_sale_payment = payment
            row.save(update_fields=['reference_sale_payment'])
        Sale.objects.filter(pk=sale.pk).update(amount_paid=sale.total_amount)


class Migration(migrations.Migration):

    dependencies = [
        ('app1', '0057_sale_payments'),
    ]

    operations = [
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]

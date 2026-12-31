"""Deposits and installments for salon services.

A service can be paid in full on the day, or partly (a deposit) with the rest paid later. Each payment is a
ServiceSalePayment with its own CashFlow revenue row dated when the money came in, the same cash-basis rule as
product credit sales (app1/inventory.py). Commission stays on the full price of the service.
"""
from decimal import Decimal

from django.db import transaction as db_transaction
from django.db.models import Sum
from django.utils import timezone

from .audit import record_audit
from .inventory import SaleError, _money
from .models import CashFlow, ServiceSale, ServiceSalePayment


def _sync_revenue(payment):
    sale = payment.service_sale
    full = payment.amount == sale.amount
    CashFlow.objects.update_or_create(reference_service_payment=payment, defaults={
        'transaction_type': 'REVENUE',
        'shop': 'beauty',
        'amount': payment.amount,
        'description': f'Service: {sale.service_name}' if full else f'Payment for service: {sale.service_name}',
        'reference_service_sale': sale,
        'created_by': payment.created_by,
    })
    # created_at is auto_now_add, so backdate via update() to keep analytics on the day paid.
    CashFlow.objects.filter(reference_service_payment=payment).update(created_at=payment.paid_at)


def _refresh_paid(sale):
    paid = sale.payments.aggregate(t=Sum('amount'))['t'] or Decimal('0')
    ServiceSale.objects.filter(pk=sale.pk).update(amount_paid=paid)
    sale.amount_paid = paid


def _snapshot(payment):
    return {'amount': str(_money(payment.amount)), 'method': payment.method,
            'paid_at': payment.paid_at.isoformat(), 'note': payment.note}


def after_service_sale_saved(sale, before, paid_now=None):
    """Called from ServiceSale.save(). `before` holds the amount, amount_paid and served_at the row had
    (None for a new sale). A new sale gets one payment of paid_now (the full price when not given). On an edit,
    a sale paid in one go keeps being paid in full; payments dated the old served_at move with it."""
    # Revenue rows from before payments existed would double count; payments carry the revenue now.
    CashFlow.objects.filter(reference_service_sale=sale, transaction_type='REVENUE',
                            reference_service_payment__isnull=True).delete()
    payments = list(sale.payments.all())
    if before is None:
        paid = sale.amount if paid_now is None else _money(paid_now)
        if paid > 0:
            payments = [ServiceSalePayment.objects.create(
                service_sale=sale, amount=paid, method=sale.payment_method, paid_at=sale.served_at,
                created_by=sale.created_by)]
    else:
        paid_in_one = len(payments) == 1 and payments[0].amount == before['amount']
        for p in payments:
            changed = False
            if p.paid_at == before['served_at'] and p.paid_at != sale.served_at:
                p.paid_at = sale.served_at
                changed = True
            if paid_in_one:
                if p.amount != sale.amount:
                    p.amount = sale.amount
                    changed = True
                if p.method != sale.payment_method:
                    p.method = sale.payment_method
                    changed = True
            if changed:
                p.save()
    for p in payments:
        p.service_sale = sale
        _sync_revenue(p)
    _refresh_paid(sale)


def add_service_payment(sale, amount, actor, method='cash', paid_at=None, note=''):
    """Record a deposit or installment towards what the customer still owes for a service."""
    amount = _money(amount)
    if amount <= 0:
        raise SaleError('The payment must be more than zero.')
    if amount > sale.balance:
        raise SaleError(f'Only KES {sale.balance:,.2f} is still owed for this service.')
    with db_transaction.atomic():
        payment = ServiceSalePayment.objects.create(service_sale=sale, amount=amount, method=method, note=note,
                                                    paid_at=paid_at or timezone.now(), created_by=actor)
        _sync_revenue(payment)
        _refresh_paid(sale)
        return payment


def edit_service_payment(payment, actor, amount=None, method=None, paid_at=None, note=None):
    """Correct a payment typed in wrong. Kept in the audit trail with the values before and after."""
    sale = payment.service_sale
    before = _snapshot(payment)
    if amount is not None:
        amount = _money(amount)
        if amount <= 0:
            raise SaleError('The payment must be more than zero.')
        if sale.amount_paid - payment.amount + amount > sale.amount:
            raise SaleError(f'That would pay more than the service price of KES {sale.amount:,.2f}.')
        payment.amount = amount
    if method is not None:
        payment.method = method
    if paid_at is not None:
        payment.paid_at = paid_at
    if note is not None:
        payment.note = note
    with db_transaction.atomic():
        payment.save()
        _sync_revenue(payment)
        _refresh_paid(sale)
        after = _snapshot(payment)
        if after != before:
            record_audit(actor, 'service_payment', payment, 'edit', before, after)
        return payment


def delete_service_payment(payment, actor):
    """Remove a payment recorded by mistake (or refunded). Its revenue row goes with it."""
    sale = payment.service_sale
    with db_transaction.atomic():
        record_audit(actor, 'service_payment', payment, 'delete', _snapshot(payment))
        payment.delete()
        _refresh_paid(sale)
    return sale

from decimal import Decimal
from django.db import transaction as db_transaction
from django.db.models import Sum
from django.utils import timezone

from .audit import record_audit
from .customers import resolve_customer
from .models import InventoryTransaction, Sale, SaleEdit, SalePayment, CashFlow, Expense, Product, Handbag, Clothes


class InsufficientStockError(Exception):
    pass


def _attach_item(record, item):
    if isinstance(item, Product):
        record.product = item
    elif isinstance(item, Handbag):
        record.handbag = item
    elif isinstance(item, Clothes):
        record.clothes = item
    else:
        raise ValueError(f"Unsupported item type: {type(item)}")


def add_stock(item, quantity, unit_cost, actor, notes='', new_price=None):
    with db_transaction.atomic():
        if new_price is not None:
            item.price = new_price
        item.stock_quantity += quantity
        item.save()

        tx = InventoryTransaction(
            transaction_type='IN',
            quantity=quantity,
            unit_cost=unit_cost,
            notes=notes,
            created_by=actor,
        )
        _attach_item(tx, item)
        tx._skip_stock_adjustment = True
        tx.save()

        Expense.objects.create(
            description=f'Stock purchase: {item.name} (Qty: {quantity})',
            amount=Decimal(str(quantity)) * Decimal(str(unit_cost)),
            category='Stock Purchase',
            shop='beauty' if isinstance(item, Product) else 'fashion',
            created_by=actor,
        )
        return tx


class SaleError(Exception):
    """A sale or payment change that does not add up (overpaying, a cancelled sale...). The message is for the admin."""


def _money(value):
    return Decimal(str(value)).quantize(Decimal('0.01'))


def _set_sale_date(sale, when):
    """Move a sale to the day it really happened. created_at is auto_now_add, so only update() can change it."""
    Sale.objects.filter(pk=sale.pk).update(created_at=when)
    sale.created_at = when


def _sync_payment_revenue(payment):
    """Each payment is one revenue row, dated when the money came in (cash basis)."""
    sale = payment.sale
    item = sale._target_item()
    name = f"{item.name if item else 'Item'} x{sale.quantity}"
    CashFlow.objects.update_or_create(reference_sale_payment=payment, defaults={
        'transaction_type': 'REVENUE',
        'shop': 'beauty' if sale.product_id else 'fashion',  # Product = Beauty; Handbag/Clothes = Fashion
        'amount': payment.amount,
        'description': f'Sale: {name}' if payment.amount == sale.total_amount else f'Payment for sale: {name}',
        'reference_sale': sale,
        'created_by': payment.created_by,
    })
    CashFlow.objects.filter(reference_sale_payment=payment).update(created_at=payment.paid_at)


def _refresh_paid(sale):
    paid = sale.payments.aggregate(t=Sum('amount'))['t'] or Decimal('0')
    Sale.objects.filter(pk=sale.pk).update(amount_paid=paid)
    sale.amount_paid = paid


def _payment_snapshot(payment):
    return {'amount': str(_money(payment.amount)), 'method': payment.method,
            'paid_at': payment.paid_at.isoformat(), 'note': payment.note}


def record_sale(item, quantity, unit_price, actor, customer_name='', customer_phone='',
                payment_method='cash', sold_at=None, amount_paid=None, collected=True):
    """Sell an item. amount_paid defaults to the whole price; less than that leaves a balance the customer owes
    (credit, or a deposit on installments). collected=False sets the item aside for the customer, who has not
    picked it up yet: the stock still goes down now, so it cannot be sold to someone else."""
    total = _money(Decimal(str(quantity)) * Decimal(str(unit_price)))
    paid = total if amount_paid is None else _money(amount_paid)
    if paid < 0 or paid > total:
        raise SaleError(f'The amount paid must be between 0 and the total of KES {total:,.2f}.')
    if paid < total and not (customer_name.strip() or customer_phone.strip()):
        raise SaleError('Enter the customer\'s name or phone, so you know who owes the balance.')
    with db_transaction.atomic():
        item.refresh_from_db()
        if item.stock_quantity < quantity:
            raise InsufficientStockError(
                f'Insufficient stock for {item.name}. '
                f'Available: {item.stock_quantity}, requested: {quantity}'
            )

        item.stock_quantity -= quantity
        item.save()

        sale = Sale(
            quantity=quantity,
            unit_price=unit_price,
            total_amount=total,
            customer_name=customer_name,
            customer_phone=customer_phone,
            customer=resolve_customer(customer_name, customer_phone),
            payment_method=payment_method,
            collected=collected,
            created_by=actor,
        )
        _attach_item(sale, item)
        sale._skip_stock_adjustment = True
        sale.save()
        if sold_at is not None:
            _set_sale_date(sale, sold_at)
        if collected:
            Sale.objects.filter(pk=sale.pk).update(collected_at=sale.created_at)
            sale.collected_at = sale.created_at
        if paid > 0:
            payment = SalePayment.objects.create(sale=sale, amount=paid, method=payment_method,
                                                 paid_at=sale.created_at, created_by=actor)
            _sync_payment_revenue(payment)
        _refresh_paid(sale)
        return sale


def _sale_snapshot(sale):
    return {
        'quantity': sale.quantity,
        'unit_price': str(Decimal(sale.unit_price).quantize(Decimal('0.01'))),
        'customer_name': sale.customer_name,
        'customer_phone': sale.customer_phone,
        'payment_method': sale.payment_method,
        'sold_at': sale.created_at.isoformat(),
    }


def edit_sale(sale, actor, quantity=None, unit_price=None, customer_name=None, customer_phone=None,
              payment_method=None, sold_at=None):
    """Correct a recorded sale. A sale paid in full by one payment keeps that payment equal to the price
    (so fixing a typo in the price fixes the revenue too). A sale on credit keeps its payments; only the
    balance changes, and the price cannot drop below what has already been paid."""
    if sale.cancelled_at:
        raise SaleError('This sale was cancelled and can no longer be changed.')
    with db_transaction.atomic():
        item = sale._target_item()
        item.refresh_from_db()
        before = _sale_snapshot(sale)
        payments = list(sale.payments.all())
        paid_in_one = len(payments) == 1 and payments[0].amount == sale.total_amount
        new_total = _money((quantity or sale.quantity) * Decimal(str(unit_price if unit_price is not None else sale.unit_price)))
        if not paid_in_one and new_total < sale.amount_paid:
            raise SaleError(f'KES {sale.amount_paid:,.2f} has already been paid, so the total cannot be less than that.')
        if quantity is not None and quantity != sale.quantity:
            delta = quantity - sale.quantity
            if delta > item.stock_quantity:
                raise InsufficientStockError(
                    f'Insufficient stock for {item.name}. '
                    f'Available: {item.stock_quantity}, additional needed: {delta}'
                )
            item.stock_quantity -= delta
            item.save()
            sale.quantity = quantity
        if unit_price is not None:
            sale.unit_price = Decimal(str(unit_price))
        if customer_name is not None:
            sale.customer_name = customer_name
        if customer_phone is not None and customer_phone != sale.customer_phone:
            sale.customer_phone = customer_phone
            sale.customer = resolve_customer(sale.customer_name, customer_phone)
        if payment_method is not None:
            sale.payment_method = payment_method
        sale.save()  # recomputes total_amount; not a new sale, so no stock/cashflow side effects

        old_date = sale.created_at
        if sold_at is not None and sold_at != old_date:
            _set_sale_date(sale, sold_at)
        for p in payments:
            if paid_in_one:
                p.amount = sale.total_amount
                if payment_method is not None:
                    p.method = payment_method
            if p.paid_at == old_date:  # taken when the sale was made, so it moves with it
                p.paid_at = sale.created_at
            p.save()
            _sync_payment_revenue(p)  # the description names the quantity, so refresh it either way
        if sale.collected and sale.collected_at == old_date:
            Sale.objects.filter(pk=sale.pk).update(collected_at=sale.created_at)
            sale.collected_at = sale.created_at
        _refresh_paid(sale)

        after = _sale_snapshot(sale)
        if after != before:
            SaleEdit.objects.create(
                sale=sale, sale_ref=sale.pk, item_name=item.name,
                editor=actor, editor_username=actor.username, before=before, after=after,
            )
        return sale


def add_payment(sale, amount, actor, method='cash', paid_at=None, note=''):
    """Record a deposit or installment towards what the customer still owes."""
    amount = _money(amount)
    if sale.cancelled_at:
        raise SaleError('This sale was cancelled.')
    if amount <= 0:
        raise SaleError('The payment must be more than zero.')
    if amount > sale.balance:
        raise SaleError(f'Only KES {sale.balance:,.2f} is still owed on this sale.')
    with db_transaction.atomic():
        payment = SalePayment.objects.create(sale=sale, amount=amount, method=method, note=note,
                                             paid_at=paid_at or timezone.now(), created_by=actor)
        _sync_payment_revenue(payment)
        _refresh_paid(sale)
        return payment


def edit_payment(payment, actor, amount=None, method=None, paid_at=None, note=None):
    """Correct a payment typed in wrong. Kept in the audit trail with the values before and after."""
    sale = payment.sale
    before = _payment_snapshot(payment)
    if amount is not None:
        amount = _money(amount)
        if amount <= 0:
            raise SaleError('The payment must be more than zero.')
        if sale.amount_paid - payment.amount + amount > sale.total_amount:
            raise SaleError(f'That would pay more than the sale total of KES {sale.total_amount:,.2f}.')
        payment.amount = amount
    if method is not None:
        payment.method = method
    if paid_at is not None:
        payment.paid_at = paid_at
    if note is not None:
        payment.note = note
    with db_transaction.atomic():
        payment.save()
        _sync_payment_revenue(payment)
        _refresh_paid(sale)
        after = _payment_snapshot(payment)
        if after != before:
            record_audit(actor, 'sale_payment', payment, 'edit', before, after)
        return payment


def delete_payment(payment, actor):
    """Remove a payment recorded by mistake (or refunded). Its revenue row goes with it."""
    sale = payment.sale
    with db_transaction.atomic():
        record_audit(actor, 'sale_payment', payment, 'delete', _payment_snapshot(payment))
        payment.delete()
        _refresh_paid(sale)
    return sale


def set_collected(sale, actor, collected=True):
    """The customer picked the item up (or it was marked so by mistake)."""
    if sale.cancelled_at:
        raise SaleError('This sale was cancelled.')
    sale.collected = collected
    sale.collected_at = timezone.now() if collected else None
    sale.save(update_fields=['collected', 'collected_at'])
    return sale


def cancel_sale(sale, actor, refund=False):
    """The customer backed out: the item goes back into stock. With refund=True the money paid is given back,
    so the payments (and their revenue) are removed; otherwise the shop keeps what was paid."""
    if sale.cancelled_at:
        raise SaleError('This sale is already cancelled.')
    with db_transaction.atomic():
        item = sale._target_item()
        if item is not None:
            item.refresh_from_db()
            item.stock_quantity += sale.quantity
            item.save()
        if refund:
            for p in sale.payments.all():
                record_audit(actor, 'sale_payment', p, 'delete', _payment_snapshot(p), {'refunded': True})
                p.delete()
            _refresh_paid(sale)
        sale.cancelled_at = timezone.now()
        sale.save(update_fields=['cancelled_at'])
        return sale

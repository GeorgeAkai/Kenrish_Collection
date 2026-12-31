from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from api.analytics import inventory_summary, sales_summary
from app1.models import AuditEntry, CashFlow, Clothes, Product, Sale, SalePayment


class CreditSalesAPITest(TestCase):
    """Credit and installments: money counts as revenue when it is paid; stock goes down when the sale is made,
    even if the customer has not collected the item yet."""

    def setUp(self):
        self.admin = User.objects.create_user(username='admin', password='pass', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.leather = Clothes.objects.create(name='Leather Jacket', description='d', price=Decimal('6000'),
                                              stock_quantity=20, cost_price=Decimal('3000'))

    def sell(self, **extra):
        body = {'item_type': 'clothes', 'item_id': self.leather.id, 'quantity': 1, 'unit_price': 6000,
                'customer_name': 'Mercy', 'customer_phone': '0712345678', **extra}
        return self.client.post('/api/admin/inventory/record-sale/', body, format='json')

    def revenue(self):
        return sum((c.amount for c in CashFlow.objects.filter(transaction_type='REVENUE')), Decimal('0'))

    def pay(self, sale_id, amount, **extra):
        return self.client.post(f'/api/admin/inventory/sales/{sale_id}/payments/', {'amount': str(amount), **extra}, format='json')

    # -- recording ----------------------------------------------------------------------------------------

    def test_ordinary_sale_is_paid_in_full_with_one_payment(self):
        r = self.sell()
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual((body['amount_paid'], body['balance'], body['collected']), ('6000.00', '0.00', True))
        self.assertEqual(len(body['payments']), 1)
        self.assertEqual(self.revenue(), Decimal('6000'))

    def test_layaway_deposit_takes_stock_now_and_counts_only_the_deposit(self):
        r = self.sell(amount_paid=2000, collected=False)
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual((body['amount_paid'], body['balance'], body['collected']), ('2000.00', '4000.00', False))
        self.leather.refresh_from_db()
        self.assertEqual(self.leather.stock_quantity, 19)
        self.assertEqual(self.revenue(), Decimal('2000'))

    def test_credit_with_nothing_paid_yet(self):
        body = self.sell(amount_paid=0).json()
        self.assertEqual((body['amount_paid'], body['balance'], body['payments']), ('0.00', '6000.00', []))
        self.assertEqual(self.revenue(), Decimal('0'))

    def test_a_balance_needs_to_know_who_owes_it(self):
        r = self.sell(amount_paid=1000, customer_name='', customer_phone='')
        self.assertEqual(r.status_code, 400)
        self.assertIn('who owes', r.json()['detail'])
        self.assertFalse(Sale.objects.exists())

    def test_cannot_pay_more_than_the_total_up_front(self):
        self.assertEqual(self.sell(amount_paid=7000).status_code, 400)
        self.assertEqual(self.sell(amount_paid=-1).status_code, 400)

    # -- installments -------------------------------------------------------------------------------------

    def test_installments_reduce_the_balance_and_each_is_revenue_on_its_day(self):
        sale_id = self.sell(amount_paid=2000, collected=False).json()['id']
        when = timezone.now() - timedelta(days=1)
        r = self.pay(sale_id, 1500, method='mpesa', paid_at=when.isoformat(), note='second installment')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()['amount_paid'], r.json()['balance']), ('3500.00', '2500.00'))
        payment = SalePayment.objects.get(sale_id=sale_id, amount=Decimal('1500'))
        self.assertEqual((payment.method, payment.note), ('mpesa', 'second installment'))
        self.assertEqual(payment.cashflow.created_at, when)
        self.assertEqual(self.revenue(), Decimal('3500'))

    def test_cannot_pay_more_than_is_owed(self):
        sale_id = self.sell(amount_paid=5000).json()['id']
        r = self.pay(sale_id, 1500)
        self.assertEqual(r.status_code, 400)
        self.assertIn('1,000.00', r.json()['detail'])
        self.assertEqual(self.pay(sale_id, 0).status_code, 400)

    def test_a_wrong_payment_can_be_corrected_and_the_correction_is_audited(self):
        sale_id = self.sell(amount_paid=2000).json()['id']
        pid = SalePayment.objects.get(sale_id=sale_id).id
        r = self.client.patch(f'/api/admin/inventory/sales/{sale_id}/payments/{pid}/',
                              {'amount': '2500', 'method': 'mpesa'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['amount_paid'], '2500.00')
        self.assertEqual(self.revenue(), Decimal('2500'))
        audit = AuditEntry.objects.get(kind='sale_payment', action='edit')
        self.assertEqual((audit.before['amount'], audit.after['amount'], audit.after['method']), ('2000.00', '2500.00', 'mpesa'))

    def test_correcting_a_payment_cannot_overpay(self):
        sale_id = self.sell(amount_paid=2000).json()['id']
        pid = SalePayment.objects.get(sale_id=sale_id).id
        r = self.client.patch(f'/api/admin/inventory/sales/{sale_id}/payments/{pid}/', {'amount': '7000'}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_a_payment_entered_by_mistake_can_be_deleted(self):
        sale_id = self.sell(amount_paid=2000).json()['id']
        self.pay(sale_id, 1000)
        pid = SalePayment.objects.get(sale_id=sale_id, amount=Decimal('1000')).id
        r = self.client.delete(f'/api/admin/inventory/sales/{sale_id}/payments/{pid}/')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['balance'], '4000.00')
        self.assertEqual(self.revenue(), Decimal('2000'))
        self.assertTrue(AuditEntry.objects.filter(kind='sale_payment', action='delete').exists())

    def test_payment_of_another_sale_is_404(self):
        a = self.sell(amount_paid=2000).json()['id']
        b = self.sell(amount_paid=2000).json()['id']
        pid = SalePayment.objects.get(sale_id=a).id
        self.assertEqual(self.client.delete(f'/api/admin/inventory/sales/{b}/payments/{pid}/').status_code, 404)

    # -- collecting and cancelling ------------------------------------------------------------------------

    def test_marking_collected(self):
        sale_id = self.sell(amount_paid=6000, collected=False).json()['id']
        r = self.client.post(f'/api/admin/inventory/sales/{sale_id}/collect/', {'collected': True}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(r.json()['collected'])
        self.assertIsNotNone(r.json()['collected_at'])

    def test_cancel_keeping_the_deposit_returns_stock_and_keeps_the_revenue(self):
        sale_id = self.sell(amount_paid=2000, collected=False).json()['id']
        r = self.client.post(f'/api/admin/inventory/sales/{sale_id}/cancel/', {'refund': False}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIsNotNone(r.json()['cancelled_at'])
        self.leather.refresh_from_db()
        self.assertEqual(self.leather.stock_quantity, 20)
        self.assertEqual(self.revenue(), Decimal('2000'))
        # A cancelled sale takes no more payments or edits, and cannot be cancelled twice.
        self.assertEqual(self.pay(sale_id, 100).status_code, 400)
        self.assertEqual(self.client.patch(f'/api/admin/inventory/sales/{sale_id}/', {'quantity': 2}, format='json').status_code, 400)
        self.assertEqual(self.client.post(f'/api/admin/inventory/sales/{sale_id}/cancel/', {}, format='json').status_code, 400)

    def test_cancel_with_refund_removes_the_money_too(self):
        sale_id = self.sell(amount_paid=2000, collected=False).json()['id']
        self.client.post(f'/api/admin/inventory/sales/{sale_id}/cancel/', {'refund': True}, format='json')
        self.assertEqual(self.revenue(), Decimal('0'))
        self.assertEqual(Sale.objects.get(pk=sale_id).amount_paid, Decimal('0'))

    def test_cancelled_sales_do_not_count_as_sales(self):
        sale_id = self.sell().json()['id']
        self.assertEqual(inventory_summary()['today_sales_count'], 1)
        self.client.post(f'/api/admin/inventory/sales/{sale_id}/cancel/', {'refund': True}, format='json')
        summary = inventory_summary()
        self.assertEqual((summary['today_sales_count'], summary['today_sales_total']), (0, '0.00'))

    # -- the balances page --------------------------------------------------------------------------------

    def test_balances_lists_what_is_owed_and_what_is_waiting_to_be_collected(self):
        owing = self.sell(amount_paid=2000).json()['id']                         # collected, owes 4000
        waiting = self.sell(amount_paid=6000, collected=False).json()['id']      # paid up, not collected
        self.sell()                                                              # settled: not listed
        cancelled = self.sell(amount_paid=1000, collected=False).json()['id']
        self.client.post(f'/api/admin/inventory/sales/{cancelled}/cancel/', {}, format='json')
        r = self.client.get('/api/admin/inventory/balances/')
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual({s['id'] for s in body['results']}, {owing, waiting})
        self.assertEqual((body['total_owed'], body['owing_count'], body['uncollected_count']), ('4000.00', 1, 1))

    def test_balances_can_be_limited_to_one_shop(self):
        serum = Product.objects.create(name='Serum', description='d', price=Decimal('500'), image='',
                                       stock_quantity=5, cost_price=Decimal('300'), reorder_level=1)
        self.client.post('/api/admin/inventory/record-sale/', {'item_type': 'product', 'item_id': serum.id, 'quantity': 1,
                         'unit_price': 500, 'amount_paid': 0, 'customer_name': 'Jane'}, format='json')
        self.sell(amount_paid=0)
        body = self.client.get('/api/admin/inventory/balances/', {'shop': 'beauty'}).json()
        self.assertEqual([s['item_name'] for s in body['results']], ['Serum'])
        self.assertEqual(body['total_owed'], '500.00')

    def test_inventory_summary_shows_what_is_owed(self):
        self.sell(amount_paid=2000)
        self.sell(amount_paid=6000, collected=False)
        s = inventory_summary('fashion')
        self.assertEqual((s['total_owed'], s['owing_count'], s['uncollected_count']), ('4000.00', 1, 1))

    # -- editing a sale that has payments -----------------------------------------------------------------

    def test_fixing_the_price_of_a_cash_sale_fixes_its_payment_too(self):
        sale_id = self.sell().json()['id']
        r = self.client.patch(f'/api/admin/inventory/sales/{sale_id}/', {'unit_price': '5500'}, format='json')
        self.assertEqual((r.json()['amount_paid'], r.json()['balance']), ('5500.00', '0.00'))
        self.assertEqual(self.revenue(), Decimal('5500'))

    def test_changing_the_price_of_a_credit_sale_changes_only_the_balance(self):
        sale_id = self.sell(amount_paid=2000).json()['id']
        r = self.client.patch(f'/api/admin/inventory/sales/{sale_id}/', {'unit_price': '5000'}, format='json')
        self.assertEqual((r.json()['amount_paid'], r.json()['balance']), ('2000.00', '3000.00'))
        r = self.client.patch(f'/api/admin/inventory/sales/{sale_id}/', {'unit_price': '1500'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('already been paid', r.json()['detail'])

    def test_moving_the_sale_date_moves_the_payment_taken_with_it_but_not_later_ones(self):
        sale_id = self.sell(amount_paid=2000).json()['id']
        later = timezone.now()
        self.pay(sale_id, 1000, paid_at=later.isoformat())
        new_day = timezone.now() - timedelta(days=5)
        self.client.patch(f'/api/admin/inventory/sales/{sale_id}/', {'sold_at': new_day.isoformat()}, format='json')
        deposit, installment = SalePayment.objects.filter(sale_id=sale_id).order_by('amount').reverse()
        self.assertEqual(deposit.paid_at, new_day)
        self.assertEqual(deposit.cashflow.created_at, new_day)
        self.assertEqual(installment.paid_at, later)

    def test_revenue_follows_payments_in_the_analytics(self):
        sale_id = self.sell(amount_paid=2000).json()['id']
        self.pay(sale_id, 1000)
        self.assertEqual(sales_summary('today', 'fashion')['revenue'], Decimal('3000'))

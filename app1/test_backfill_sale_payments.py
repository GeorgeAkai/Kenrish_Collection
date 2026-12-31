from decimal import Decimal

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase


class BackfillSalePaymentsTest(TransactionTestCase):
    """0058 gives every sale recorded before installments one payment for its total, hangs the existing revenue
    row on it, and creates no new revenue."""

    before = [('app1', '0056_invoice_services_and_categories')]
    after = [('app1', '0058_backfill_sale_payments')]

    def setUp(self):
        executor = MigrationExecutor(connection)
        executor.migrate(self.before)
        old = executor.loader.project_state(self.before).apps
        User = old.get_model('auth', 'User')
        Product = old.get_model('app1', 'Product')
        Sale = old.get_model('app1', 'Sale')
        CashFlow = old.get_model('app1', 'CashFlow')
        user = User.objects.create(username='admin')
        serum = Product.objects.create(name='Serum', description='d', price=Decimal('500'), image='',
                                       stock_quantity=10, cost_price=Decimal('300'), reorder_level=2)
        self.with_revenue = Sale.objects.create(product=serum, quantity=2, unit_price=Decimal('500'), total_amount=Decimal('1000'),
                                                payment_method='mpesa', created_by=user)
        CashFlow.objects.create(transaction_type='REVENUE', shop='beauty', amount=Decimal('1000'), description='Sale',
                                reference_sale=self.with_revenue, created_by=user)
        # e.g. its revenue row was cleared by a dashboard reset: still paid, but no revenue is invented for it.
        self.without_revenue = Sale.objects.create(product=serum, quantity=1, unit_price=Decimal('500'), total_amount=Decimal('500'),
                                                   created_by=user)

        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(self.after)
        self.apps = executor.loader.project_state(self.after).apps

    def tearDown(self):
        MigrationExecutor(connection).migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())

    def test_each_old_sale_is_paid_in_full_by_one_payment_with_its_revenue_linked(self):
        Sale = self.apps.get_model('app1', 'Sale')
        SalePayment = self.apps.get_model('app1', 'SalePayment')
        CashFlow = self.apps.get_model('app1', 'CashFlow')

        sale = Sale.objects.get(pk=self.with_revenue.pk)
        self.assertEqual(sale.amount_paid, Decimal('1000'))
        payment = SalePayment.objects.get(sale=sale)
        self.assertEqual((payment.amount, payment.method, payment.paid_at), (Decimal('1000'), 'mpesa', sale.created_at))
        self.assertEqual(CashFlow.objects.get(reference_sale=sale).reference_sale_payment_id, payment.id)

        other = Sale.objects.get(pk=self.without_revenue.pk)
        self.assertEqual(other.amount_paid, Decimal('500'))
        self.assertEqual(SalePayment.objects.filter(sale=other).count(), 1)
        self.assertEqual(CashFlow.objects.count(), 1)  # no revenue created

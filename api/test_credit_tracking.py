from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app1.models import Clothes, Customer, Product, Sale


class CreditTrackingTest(TestCase):
    """Analytics and customer profiles show paid vs unpaid money on product sales, and who still owes."""

    def setUp(self):
        self.admin = User.objects.create_user(username='admin', password='pass', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.jacket = Clothes.objects.create(name='Leather Jacket', description='d', price=Decimal('6000'),
                                             stock_quantity=20, cost_price=Decimal('3000'))
        self.balm = Product.objects.create(name='Lip Balm', description='d', price=Decimal('500'), stock_quantity=20)

    def sell(self, item_type, item, price, name='Mercy', phone='0712345678', paid=None, qty=1):
        body = {'item_type': item_type, 'item_id': item.id, 'quantity': qty, 'unit_price': price,
                'customer_name': name, 'customer_phone': phone}
        if paid is not None:
            body['amount_paid'] = str(paid)
        r = self.client.post('/api/admin/inventory/record-sale/', body, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()['id']

    def credit(self, **params):
        r = self.client.get('/api/admin/analytics/credit/', params)
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def test_paid_vs_unpaid_totals_for_the_period(self):
        self.sell('clothes', self.jacket, 6000, paid=2000)                       # owes 4000
        self.sell('clothes', self.jacket, 6000, name='Akinyi', phone='0722000111', paid=0)  # owes 6000
        self.sell('clothes', self.jacket, 6000, name='Wanjiru', phone='0733000222')          # paid in full
        c = self.credit(period='month', shop='fashion')
        self.assertEqual((c['sold'], c['paid'], c['unpaid']), ('18000.00', '8000.00', '10000.00'))
        self.assertEqual((c['unpaid_sales'], c['unpaid_nothing_paid']), (2, 1))

    def test_who_owes_is_grouped_per_customer_oldest_debt_first_whenever_they_bought(self):
        old = self.sell('clothes', self.jacket, 6000, paid=1000)
        Sale.objects.filter(pk=old).update(created_at=timezone.now() - timedelta(days=200))
        self.sell('clothes', self.jacket, 6000, paid=5000)                       # Mercy again: owes 1000 more
        self.sell('clothes', self.jacket, 6000, name='Akinyi', phone='0722000111', paid=3000)
        c = self.credit(period='month')
        self.assertEqual(c['total_owed'], '9000.00')                              # includes the 200-day-old debt
        self.assertEqual([(d['name'], d['owed'], d['sales']) for d in c['debtors']],
                         [('Mercy', '6000.00', 2), ('Akinyi', '3000.00', 1)])
        mercy = Customer.objects.get(phone__endswith='712345678')
        self.assertEqual(c['debtors'][0]['ref'], f'customer:{mercy.id}')

    def test_paying_off_or_cancelling_takes_them_off_the_list(self):
        sale = self.sell('clothes', self.jacket, 6000, paid=2000)
        self.client.post(f'/api/admin/inventory/sales/{sale}/payments/', {'amount': '4000'}, format='json')
        self.assertEqual(self.credit()['debtors'], [])
        sale2 = self.sell('clothes', self.jacket, 6000, paid=0)
        self.client.post(f'/api/admin/inventory/sales/{sale2}/cancel/', {'refund': False}, format='json')
        c = self.credit()
        self.assertEqual(c['debtors'], [])
        self.assertEqual(c['unpaid'], '0.00')

    def test_shop_filter_keeps_beauty_and_fashion_apart(self):
        self.sell('clothes', self.jacket, 6000, paid=0)
        self.sell('product', self.balm, 500, name='Akinyi', phone='0722000111', paid=100)
        self.assertEqual(self.credit(shop='beauty')['total_owed'], '400.00')
        self.assertEqual(self.credit(shop='fashion')['total_owed'], '6000.00')
        self.assertEqual(self.credit()['total_owed'], '6400.00')

    def test_customer_profile_and_list_show_what_they_owe(self):
        self.sell('clothes', self.jacket, 6000, paid=2000)
        self.sell('product', self.balm, 500)                                     # paid in full: not open
        mercy = Customer.objects.get(phone__endswith='712345678')
        p = self.client.get(f'/api/admin/customers/customer/{mercy.id}/').json()
        self.assertEqual((p['credit']['bought'], p['credit']['paid'], p['credit']['owed']), ('6500.00', '2500.00', '4000.00'))
        self.assertEqual([(s['item'], s['balance']) for s in p['credit']['open_sales']], [('Leather Jacket', '4000.00')])
        rows = self.client.get('/api/admin/customers/').json()
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertEqual([r['owed'] for r in rows if r['ref'] == f'customer:{mercy.id}'], ['4000.00'])

    def test_credit_tracker_is_admin_only(self):
        self.client.force_authenticate(User.objects.create_user(username='shopper', password='p'))
        self.assertEqual(self.client.get('/api/admin/analytics/credit/').status_code, 403)

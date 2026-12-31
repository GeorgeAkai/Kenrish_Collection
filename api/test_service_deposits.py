from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app1.models import AuditEntry, CashFlow, Customer, Service, ServiceSale, ServiceSalePayment


class ServiceDepositTest(TestCase):
    """A salon service can be paid in full, or with a deposit and installments; revenue follows the money."""

    def setUp(self):
        self.admin = User.objects.create_user(username='admin', password='pass', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.braids = Service.objects.create(name='Box Braids', short_description='s', full_description='f')

    def record(self, **extra):
        body = {'service': self.braids.id, 'amount': '4000', 'payment_method': 'mpesa',
                'customer_name': 'Mercy', 'customer_phone': '0712345678', **extra}
        r = self.client.post('/api/admin/service-sales/', body, format='json')
        return r

    def revenue(self, sale_id):
        return sorted(CashFlow.objects.filter(reference_service_sale_id=sale_id, transaction_type='REVENUE')
                      .values_list('amount', flat=True))

    def test_left_out_paid_now_means_paid_in_full(self):
        r = self.record()
        self.assertEqual(r.status_code, 201, r.content)
        d = r.json()
        self.assertEqual((d['amount_paid'], d['balance'], len(d['payments'])), ('4000.00', '0.00', 1))
        self.assertEqual(d['payments'][0]['method'], 'mpesa')
        self.assertEqual(self.revenue(d['id']), [Decimal('4000')])

    def test_a_deposit_leaves_a_balance_and_only_the_deposit_is_revenue(self):
        d = self.record(paid_now='1500').json()
        self.assertEqual((d['amount_paid'], d['balance']), ('1500.00', '2500.00'))
        self.assertEqual(self.revenue(d['id']), [Decimal('1500')])
        # Commission is still on the full price of the service, not on what was paid so far.
        self.assertEqual(ServiceSale.objects.get(pk=d['id']).amount, Decimal('4000'))

    def test_nothing_paid_yet_records_no_revenue(self):
        d = self.record(paid_now='0').json()
        self.assertEqual((d['amount_paid'], d['payments']), ('0.00', []))
        self.assertEqual(self.revenue(d['id']), [])

    def test_paid_now_cannot_be_more_than_the_amount(self):
        r = self.record(paid_now='5000')
        self.assertEqual(r.status_code, 400)
        self.assertIn('paid_now', r.json())

    def test_a_balance_needs_a_customer(self):
        r = self.record(paid_now='1000', customer_name='', customer_phone='')
        self.assertEqual(r.status_code, 400)
        self.assertIn('customer_name', r.json())

    def test_installments_pay_it_off_each_dated_when_paid(self):
        sid = self.record(paid_now='1000').json()['id']
        yesterday = (timezone.now() - timedelta(days=1)).isoformat()
        r = self.client.post(f'/api/admin/service-sales/{sid}/payments/',
                             {'amount': '2000', 'method': 'cash', 'paid_at': yesterday}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['balance'], '1000.00')
        r = self.client.post(f'/api/admin/service-sales/{sid}/payments/', {'amount': '2000'}, format='json')
        self.assertEqual(r.status_code, 400)                          # only 1000 is still owed
        self.assertIn('1,000.00', r.json()['detail'])
        r = self.client.post(f'/api/admin/service-sales/{sid}/payments/', {'amount': '1000'}, format='json')
        self.assertEqual(r.json()['balance'], '0.00')
        self.assertEqual(self.revenue(sid), [Decimal('1000'), Decimal('1000'), Decimal('2000')])
        p = ServiceSalePayment.objects.get(service_sale_id=sid, amount=2000)
        self.assertEqual(CashFlow.objects.get(reference_service_payment=p).created_at.date(),
                         (timezone.now() - timedelta(days=1)).date())

    def test_editing_and_deleting_a_payment_is_audited_and_moves_the_revenue(self):
        sid = self.record(paid_now='1000').json()['id']
        pid = ServiceSalePayment.objects.get(service_sale_id=sid).id
        r = self.client.patch(f'/api/admin/service-sales/{sid}/payments/{pid}/', {'amount': '1200'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['amount_paid'], '1200.00')
        self.assertEqual(self.revenue(sid), [Decimal('1200')])
        r = self.client.patch(f'/api/admin/service-sales/{sid}/payments/{pid}/', {'amount': '5000'}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.delete(f'/api/admin/service-sales/{sid}/payments/{pid}/')
        self.assertEqual((r.status_code, r.json()['amount_paid']), (200, '0.00'))
        self.assertEqual(self.revenue(sid), [])
        self.assertEqual(list(AuditEntry.objects.filter(kind='service_payment').values_list('action', flat=True)
                              .order_by('id')), ['edit', 'delete'])

    def test_editing_a_sale_paid_in_full_keeps_it_paid_in_full(self):
        sid = self.record().json()['id']
        served = (timezone.now() - timedelta(days=3)).isoformat()
        r = self.client.patch(f'/api/admin/service-sales/{sid}/',
                              {'amount': '3500', 'payment_method': 'cash', 'served_at': served}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()['amount_paid'], r.json()['balance']), ('3500.00', '0.00'))
        p = ServiceSalePayment.objects.get(service_sale_id=sid)
        self.assertEqual((p.amount, p.method), (Decimal('3500'), 'cash'))
        row = CashFlow.objects.get(reference_service_sale_id=sid, transaction_type='REVENUE')
        self.assertEqual((row.amount, row.created_at.date()), (Decimal('3500'), p.paid_at.date()))
        self.assertEqual(p.paid_at.date(), (timezone.now() - timedelta(days=3)).date())

    def test_a_deposit_sale_cannot_be_priced_below_what_was_paid(self):
        sid = self.record(paid_now='1500').json()['id']
        r = self.client.patch(f'/api/admin/service-sales/{sid}/', {'amount': '1000'}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(f'/api/admin/service-sales/{sid}/', {'amount': '5000'}, format='json')
        self.assertEqual(r.json()['balance'], '3500.00')              # a raised price is owed, not auto-paid

    def test_owing_filter_lists_only_services_with_a_balance(self):
        self.record()
        owing = self.record(paid_now='500').json()['id']
        r = self.client.get('/api/admin/service-sales/', {'owing': '1'})
        self.assertEqual([s['id'] for s in r.json()['results']], [owing])

    def test_service_balances_show_in_the_credit_tracker_and_profile(self):
        self.record(paid_now='1000')
        c = self.client.get('/api/admin/analytics/credit/', {'period': 'month', 'shop': 'beauty'}).json()
        self.assertEqual((c['sold'], c['paid'], c['unpaid'], c['total_owed']),
                         ('4000.00', '1000.00', '3000.00', '3000.00'))
        self.assertEqual([(d['name'], d['items']) for d in c['debtors']], [('Mercy', ['Box Braids'])])
        fashion = self.client.get('/api/admin/analytics/credit/', {'period': 'month', 'shop': 'fashion'}).json()
        self.assertEqual(fashion['debtors'], [])
        mercy = Customer.objects.get(phone__endswith='712345678')
        p = self.client.get(f'/api/admin/customers/customer/{mercy.id}/').json()
        self.assertEqual(p['credit']['owed'], '3000.00')
        self.assertEqual([(s['item'], s['kind'], s['balance']) for s in p['credit']['open_sales']],
                         [('Box Braids', 'service', '3000.00')])

    def test_deleting_the_sale_removes_its_payments_and_revenue(self):
        sid = self.record(paid_now='1000').json()['id']
        self.client.delete(f'/api/admin/service-sales/{sid}/')
        self.assertFalse(ServiceSalePayment.objects.exists())
        self.assertFalse(CashFlow.objects.filter(transaction_type='REVENUE').exists())

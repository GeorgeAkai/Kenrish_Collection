from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app1.models import Employee, Expense, Service, ServiceSale
from app1.payroll import post_due_salaries


class CommissionTest(TestCase):
    """Workers who are not salaried earn a share of each service they do: 40% for haircuts, dreadlocks and
    nails, 50% for hairdressing. The share is a Commission expense for Kenrish Beauty."""

    def setUp(self):
        self.admin = User.objects.create_user(username='admin', password='pass', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        mk = lambda name, rate: Service.objects.create(name=name, short_description='s', full_description='f',
                                                       commission_rate=rate)
        self.hairdressing = mk('Hairdressing', Decimal('50'))
        self.haircut = mk('Hair Cuts', Decimal('40'))
        self.facial = mk('Facial', None)  # no commission set
        self.jane = Employee.objects.create(name='Jane', start_date=date(2026, 1, 1), pay_type='commission',
                                            monthly_salary=0, shop='beauty', created_by=self.admin)
        self.mary = Employee.objects.create(name='Mary', start_date=date(2026, 1, 1), monthly_salary=Decimal('15000'),
                                            shop='beauty', created_by=self.admin)

    def record(self, service, amount, worker=None, **extra):
        body = {'service': service.id, 'amount': str(amount), 'payment_method': 'cash', **extra}
        if worker:
            body['worker'] = worker.id
        r = self.client.post('/api/admin/service-sales/', body, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()

    def test_commission_worker_earns_the_service_rate(self):
        s = self.record(self.hairdressing, 2000, self.jane)
        self.assertEqual((s['commission_rate'], s['commission_amount'], s['worker_name']), ('50.00', '1000.00', 'Jane'))
        s = self.record(self.haircut, 500, self.jane)
        self.assertEqual(s['commission_amount'], '200.00')

    def test_commission_is_a_beauty_expense_on_the_day_served(self):
        served = timezone.now() - timedelta(days=2)
        s = self.record(self.hairdressing, 2000, self.jane, served_at=served.isoformat())
        exp = Expense.objects.get(service_sale_id=s['id'])
        self.assertEqual((exp.amount, exp.category, exp.shop), (Decimal('1000.00'), 'Commission', 'beauty'))
        self.assertEqual(exp.date_purchased, timezone.localdate(served))
        self.assertIn('Jane', exp.description)

    def test_salaried_worker_or_no_worker_earns_no_commission(self):
        for worker in (self.mary, None):
            s = self.record(self.hairdressing, 2000, worker)
            self.assertEqual(s['commission_amount'], '0.00')
        self.assertFalse(Expense.objects.filter(category='Commission').exists())

    def test_service_without_a_rate_earns_no_commission(self):
        s = self.record(self.facial, 1500, self.jane)
        self.assertEqual(s['commission_amount'], '0.00')
        self.assertFalse(Expense.objects.exists())

    def test_editing_amount_or_service_or_worker_keeps_the_expense_in_step(self):
        s = self.record(self.haircut, 500, self.jane)
        url = f"/api/admin/service-sales/{s['id']}/"
        r = self.client.patch(url, {'amount': '1000'}, format='json').json()
        self.assertEqual(r['commission_amount'], '400.00')
        r = self.client.patch(url, {'service': self.hairdressing.id}, format='json').json()
        self.assertEqual((r['commission_rate'], r['commission_amount']), ('50.00', '500.00'))
        self.assertEqual(Expense.objects.get(service_sale_id=s['id']).amount, Decimal('500.00'))
        r = self.client.patch(url, {'worker': self.mary.id}, format='json').json()
        self.assertEqual(r['commission_amount'], '0.00')
        self.assertFalse(Expense.objects.filter(service_sale_id=s['id']).exists())

    def test_changing_a_service_rate_later_does_not_rewrite_past_commission(self):
        s = self.record(self.haircut, 500, self.jane)
        self.haircut.commission_rate = Decimal('45')
        self.haircut.save()
        r = self.client.patch(f"/api/admin/service-sales/{s['id']}/", {'notes': 'tip given'}, format='json').json()
        self.assertEqual(r['commission_amount'], '200.00')

    def test_deleting_the_sale_removes_its_commission_expense(self):
        s = self.record(self.haircut, 500, self.jane)
        self.client.delete(f"/api/admin/service-sales/{s['id']}/")
        self.assertFalse(Expense.objects.exists())

    def test_report_totals_commission_per_worker_for_a_period(self):
        self.record(self.hairdressing, 2000, self.jane)
        self.record(self.haircut, 500, self.jane)
        self.record(self.haircut, 500, self.mary)
        old = timezone.now() - timedelta(days=40)
        self.record(self.haircut, 1000, self.jane, served_at=old.isoformat())
        today = timezone.localdate().isoformat()
        rows = self.client.get('/api/admin/commissions/', {'date_from': today, 'date_to': today}).json()
        self.assertEqual(rows, [{'worker': self.jane.id, 'name': 'Jane', 'services': 2,
                                 'sales_total': '2500.00', 'commission_total': '1200.00'}])

    def test_report_is_admin_only(self):
        member = User.objects.create_user(username='member', password='pass')
        client = APIClient()
        client.force_authenticate(member)
        self.assertEqual(client.get('/api/admin/commissions/').status_code, 403)

    def test_commission_worker_needs_no_salary_and_gets_no_payroll(self):
        r = self.client.post('/api/admin/employees/', {
            'name': 'Wanjiru', 'start_date': '2026-01-01', 'pay_type': 'commission', 'shop': 'beauty',
        }, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()['pay_type'], r.json()['monthly_salary']), ('commission', '0.00'))
        post_due_salaries()
        self.assertFalse(Expense.objects.filter(employee__pay_type='commission').exists())
        self.assertTrue(Expense.objects.filter(employee=self.mary).exists())

    def test_salaried_worker_still_needs_a_salary(self):
        r = self.client.post('/api/admin/employees/', {
            'name': 'Akinyi', 'start_date': '2026-01-01', 'pay_type': 'salary', 'shop': 'beauty',
        }, format='json')
        self.assertEqual(r.status_code, 400)

    def test_rates_are_not_shown_on_the_public_services_list(self):
        rows = APIClient().get('/api/services/').json()
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertTrue(rows)
        self.assertNotIn('commission_rate', rows[0])
        admin_rows = self.client.get('/api/admin/services/').json()
        admin_rows = admin_rows['results'] if isinstance(admin_rows, dict) else admin_rows
        self.assertIn('commission_rate', admin_rows[0])

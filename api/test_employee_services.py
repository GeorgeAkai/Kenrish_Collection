from datetime import date
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from app1.models import AuditEntry, Employee, EmployeeService, Service


class EmployeeServicesTest(TestCase):
    """Each employee lists the services they do, optionally with their own commission rate for each one.
    Commission then uses their rate, falling back to the service's standard rate."""

    def setUp(self):
        self.admin = User.objects.create_user(username='admin', password='pass', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        mk = lambda name, rate: Service.objects.create(name=name, short_description='s', full_description='f',
                                                       commission_rate=rate)
        self.braids = mk('Braiding', Decimal('50'))
        self.nails = mk('Nails', Decimal('40'))
        self.facial = mk('Facial', None)

    def add_employee(self, services, **over):
        body = {'name': 'Jane', 'start_date': '2026-01-01', 'pay_type': 'commission', 'shop': 'beauty',
                'services': services, **over}
        r = self.client.post('/api/admin/employees/', body, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()

    def record(self, service, amount, worker_id):
        return self.client.post('/api/admin/service-sales/', {
            'service': service.id, 'amount': str(amount), 'payment_method': 'cash', 'worker': worker_id,
        }, format='json')

    def test_adding_an_employee_saves_their_services_and_shows_both_rates(self):
        e = self.add_employee([{'service': self.braids.id, 'commission_rate': '45'}, {'service': self.nails.id}])
        by_name = {s['service_name']: s for s in e['services']}
        self.assertEqual(by_name['Braiding']['commission_rate'], '45.00')
        self.assertEqual(by_name['Braiding']['standard_rate'], '50.00')
        self.assertIsNone(by_name['Nails']['commission_rate'])
        listed = self.client.get('/api/admin/employees/').json()[0]
        self.assertEqual(len(listed['services']), 2)

    def test_commission_uses_their_own_rate_then_the_service_rate(self):
        jane = self.add_employee([{'service': self.braids.id, 'commission_rate': '45'}, {'service': self.nails.id}])
        r = self.record(self.braids, 2000, jane['id'])
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()['commission_rate'], r.json()['commission_amount']), ('45.00', '900.00'))
        r = self.record(self.nails, 1000, jane['id'])
        self.assertEqual((r.json()['commission_rate'], r.json()['commission_amount']), ('40.00', '400.00'))

    def test_a_worker_cannot_be_credited_with_a_service_they_do_not_do(self):
        jane = self.add_employee([{'service': self.braids.id}])
        r = self.record(self.nails, 1000, jane['id'])
        self.assertEqual(r.status_code, 400)
        self.assertIn("isn't set up to do Nails", r.json()['worker'][0])

    def test_an_employee_with_no_services_listed_can_still_do_any_service(self):
        jane = self.add_employee([])
        r = self.record(self.nails, 1000, jane['id'])
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['commission_amount'], '400.00')

    def test_changing_their_rate_later_does_not_rewrite_past_commission(self):
        jane = self.add_employee([{'service': self.braids.id, 'commission_rate': '45'}])
        sale = self.record(self.braids, 2000, jane['id']).json()
        r = self.client.patch(f"/api/admin/employees/{jane['id']}/",
                              {'services': [{'service': self.braids.id, 'commission_rate': '55'}]}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        past = self.client.get('/api/admin/service-sales/').json()
        past = past['results'] if isinstance(past, dict) else past
        self.assertEqual([s['commission_amount'] for s in past if s['id'] == sale['id']], ['900.00'])
        self.assertEqual(self.record(self.braids, 2000, jane['id']).json()['commission_amount'], '1100.00')

    def test_patch_without_services_keeps_them_and_changes_are_audited(self):
        jane = self.add_employee([{'service': self.braids.id}])
        self.client.patch(f"/api/admin/employees/{jane['id']}/", {'phone': '0712345678'}, format='json')
        self.assertEqual(EmployeeService.objects.filter(employee_id=jane['id']).count(), 1)
        self.client.patch(f"/api/admin/employees/{jane['id']}/",
                          {'services': [{'service': self.nails.id}]}, format='json')
        self.assertEqual(list(Employee.objects.get(pk=jane['id']).services.values_list('name', flat=True)), ['Nails'])
        self.assertTrue(AuditEntry.objects.filter(kind='employee', action='edit').exists())

    def test_invalid_service_lists_are_rejected(self):
        dup = self.client.post('/api/admin/employees/', {
            'name': 'Jane', 'start_date': '2026-01-01', 'pay_type': 'commission', 'shop': 'beauty',
            'services': [{'service': self.braids.id}, {'service': self.braids.id}]}, format='json')
        self.assertEqual(dup.status_code, 400)
        too_high = self.client.post('/api/admin/employees/', {
            'name': 'Jane', 'start_date': '2026-01-01', 'pay_type': 'commission', 'shop': 'beauty',
            'services': [{'service': self.braids.id, 'commission_rate': '120'}]}, format='json')
        self.assertEqual(too_high.status_code, 400)

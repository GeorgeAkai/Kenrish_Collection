from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from app1.models import HolidayBanner

TODAY = date(2026, 12, 30)


@patch('django.utils.timezone.localdate', lambda *a, **k: TODAY)
class HolidayBannerAPITest(TestCase):
    """The admin schedules holiday banners; the home page shows the one whose dates cover today."""

    def setUp(self):
        self.admin = User.objects.create_user(username='admin', password='pass', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def make(self, title, start, end, **extra):
        return HolidayBanner.objects.create(title=title, start_date=start, end_date=end, **extra)

    def current(self):
        r = APIClient().get('/api/holiday-banner/')
        self.assertEqual(r.status_code, 200)
        return r.json()['banner']

    def test_public_endpoint_returns_null_when_nothing_is_running(self):
        self.make('Happy Easter', date(2027, 3, 25), date(2027, 3, 31))
        self.assertIsNone(self.current())

    def test_public_endpoint_returns_the_banner_covering_today_inclusive(self):
        self.make('Happy New Year', TODAY, TODAY + timedelta(days=5), theme='newyear')
        banner = self.current()
        self.assertEqual(banner['title'], 'Happy New Year')
        self.assertEqual(banner['theme'], 'newyear')

    def test_switched_off_and_ended_banners_are_not_shown(self):
        self.make('Merry Christmas', date(2026, 12, 22), date(2026, 12, 28))
        self.make('Happy New Year', date(2026, 12, 29), date(2027, 1, 4), is_active=False)
        self.assertIsNone(self.current())

    def test_when_banners_overlap_the_one_that_started_last_wins(self):
        self.make('Season greetings', date(2026, 12, 1), date(2027, 1, 10))
        self.make('Happy New Year', date(2026, 12, 29), date(2027, 1, 4))
        self.assertEqual(self.current()['title'], 'Happy New Year')

    def test_admin_creates_edits_and_deletes_a_banner(self):
        r = self.client.post('/api/admin/holiday-banners/', {
            'template': 'newyear', 'theme': 'newyear', 'title': 'Happy New Year',
            'message': 'Heri ya Mwaka Mpya', 'link_url': '/offers', 'link_label': 'See offers',
            'start_date': '2026-12-29', 'end_date': '2027-01-04',
        }, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        pk = r.json()['id']

        r = self.client.patch(f'/api/admin/holiday-banners/{pk}/', {'is_active': False}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse(HolidayBanner.objects.get(pk=pk).is_active)

        self.assertEqual(len(self.client.get('/api/admin/holiday-banners/').json()), 1)
        self.assertEqual(self.client.delete(f'/api/admin/holiday-banners/{pk}/').status_code, 204)
        self.assertFalse(HolidayBanner.objects.exists())

    def test_end_date_before_start_is_rejected(self):
        r = self.client.post('/api/admin/holiday-banners/', {
            'title': 'Oops', 'start_date': '2027-01-04', 'end_date': '2026-12-29',
        }, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('end_date', r.json())

    def test_unsafe_links_are_rejected(self):
        for bad in ['javascript:alert(1)', '//evil.example', 'http://insecure.example']:
            r = self.client.post('/api/admin/holiday-banners/', {
                'title': 'Hi', 'start_date': '2026-12-29', 'end_date': '2027-01-04', 'link_url': bad,
            }, format='json')
            self.assertEqual(r.status_code, 400, bad)
            self.assertIn('link_url', r.json())

    def test_unknown_theme_is_rejected(self):
        r = self.client.post('/api/admin/holiday-banners/', {
            'title': 'Hi', 'theme': 'disco', 'start_date': '2026-12-29', 'end_date': '2027-01-04',
        }, format='json')
        self.assertEqual(r.status_code, 400)

    def test_customers_cannot_manage_banners(self):
        customer = User.objects.create_user(username='jane', password='pass')
        c = APIClient()
        c.force_authenticate(customer)
        self.assertEqual(c.get('/api/admin/holiday-banners/').status_code, 403)
        r = c.post('/api/admin/holiday-banners/', {'title': 'x', 'start_date': '2026-12-29', 'end_date': '2027-01-04'}, format='json')
        self.assertEqual(r.status_code, 403)

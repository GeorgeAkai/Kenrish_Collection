import re

from django.contrib.auth.models import User
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

REQUEST = '/api/auth/password-reset/request/'
CONFIRM = '/api/auth/password-reset/confirm/'
LINK_RE = re.compile(r'https://shop\.test/reset-password\?uid=(?P<uid>[\w-]+)&token=(?P<token>[\w-]+)')


@override_settings(SITE_URL='https://shop.test')
class PasswordResetAPITest(TestCase):
    def setUp(self):
        cache.clear()  # the endpoints are throttled per IP
        self.addCleanup(cache.clear)
        self.client = APIClient()
        self.user = User.objects.create_user('wanjiru', 'wanjiru@example.com', 'old-password-1')

    def request_link(self, identifier):
        res = self.client.post(REQUEST, {'identifier': identifier}, format='json')
        self.assertEqual(res.status_code, 200)
        return res

    def link_parts(self):
        self.assertEqual(len(mail.outbox), 1)
        match = LINK_RE.search(mail.outbox[0].body)
        self.assertIsNotNone(match, mail.outbox[0].body)
        return match['uid'], match['token']

    def test_email_identifier_sends_link_built_from_site_url(self):
        self.request_link('WANJIRU@example.com')
        self.assertEqual(mail.outbox[0].to, ['wanjiru@example.com'])
        self.link_parts()

    def test_username_identifier_sends_link(self):
        self.request_link('wanjiru')
        self.link_parts()

    def test_unknown_account_gets_same_answer_and_no_email(self):
        known = self.request_link('wanjiru').data
        mail.outbox.clear()
        unknown = self.request_link('nobody@example.com').data
        self.assertEqual(known, unknown)
        self.assertEqual(mail.outbox, [])

    def test_account_without_email_gets_no_email(self):
        User.objects.create_user('noemail', '', 'pw-12345678')
        self.request_link('noemail')
        self.assertEqual(mail.outbox, [])

    def test_blank_identifier_rejected(self):
        res = self.client.post(REQUEST, {'identifier': '  '}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_confirm_sets_new_password_and_link_is_single_use(self):
        self.request_link('wanjiru')
        uid, token = self.link_parts()
        res = self.client.post(CONFIRM, {'uid': uid, 'token': token, 'new_password': 'new-password-9'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password('new-password-9'))

        again = self.client.post(CONFIRM, {'uid': uid, 'token': token, 'new_password': 'another-pass-1'}, format='json')
        self.assertEqual(again.status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password('new-password-9'))

    def test_confirm_rejects_bad_token_and_bad_uid(self):
        self.request_link('wanjiru')
        uid, _ = self.link_parts()
        for payload in ({'uid': uid, 'token': 'abc-123'}, {'uid': '!!!', 'token': 'abc-123'}, {}):
            res = self.client.post(CONFIRM, {**payload, 'new_password': 'new-password-9'}, format='json')
            self.assertEqual(res.status_code, 400, payload)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password('old-password-1'))

    def test_confirm_rejects_short_password_without_using_up_link(self):
        self.request_link('wanjiru')
        uid, token = self.link_parts()
        short = self.client.post(CONFIRM, {'uid': uid, 'token': token, 'new_password': 'short'}, format='json')
        self.assertEqual(short.status_code, 400)
        ok = self.client.post(CONFIRM, {'uid': uid, 'token': token, 'new_password': 'long-enough-1'}, format='json')
        self.assertEqual(ok.status_code, 200)

    def test_inactive_user_cannot_reset(self):
        self.request_link('wanjiru')
        uid, token = self.link_parts()
        self.user.is_active = False
        self.user.save()
        res = self.client.post(CONFIRM, {'uid': uid, 'token': token, 'new_password': 'new-password-9'}, format='json')
        self.assertEqual(res.status_code, 400)

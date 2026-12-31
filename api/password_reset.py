"""Forgot-password flow for the React SPA.

1. POST /api/auth/password-reset/request/  {identifier}
   Emails a one-time link to the account matching the email or username.
   The answer is identical whether or not an account matched, so the endpoint
   cannot be used to find out who has an account.
2. POST /api/auth/password-reset/confirm/  {uid, token, new_password}
   Sets the new password.

Tokens are Django's default_token_generator: they are signed with the
user's current password hash and last login, so a link stops working as soon as
the password changes (single use) and after PASSWORD_RESET_TIMEOUT seconds.
No table or migration is needed.
"""
import logging

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.db.models import Q
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

logger = logging.getLogger(__name__)

MIN_PASSWORD_LENGTH = 8  # same rule as RegisterSerializer
GENERIC_SENT = ("If an account matches, we've emailed it a link to reset your password. "
                "The link works for 1 hour.")
INVALID_LINK = 'This reset link is invalid or has expired. Please request a new one.'


class PasswordResetThrottle(AnonRateThrottle):
    # Own scope, so failed logins do not use up the reset allowance.
    rate = '5/min'
    scope = 'password_reset'


def _reset_link(user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    # Built from settings, never from the request's Host header, so a forged
    # Host cannot point the emailed link at another site.
    return f"{settings.SITE_URL.rstrip('/')}/reset-password?uid={uid}&token={token}"


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([PasswordResetThrottle])
def password_reset_request(request):
    identifier = str(request.data.get('identifier', '')).strip()
    if not identifier:
        return Response({'error': 'Enter your email or username.'}, status=400)

    users = (User.objects
             .filter(Q(email__iexact=identifier) | Q(username__iexact=identifier), is_active=True)
             .exclude(email=''))[:3]
    for user in users:
        if not user.has_usable_password():
            continue
        try:
            send_mail(
                subject='Kenrish Collection: reset your password',
                message=(
                    f'Hi {user.username},\n\n'
                    f'Someone asked to reset the password for your Kenrish Collection account.\n'
                    f'Open this link to choose a new password (it works for 1 hour, once):\n\n'
                    f'  {_reset_link(user)}\n\n'
                    f'If this was not you, ignore this email: your password stays the same.\n\n'
                    f'Kenrish Collection, Shabaab, Nakuru'
                ),
                from_email=None,
                recipient_list=[user.email],
                fail_silently=False,
            )
        except Exception:  # noqa: BLE001 - mail outage must not reveal whether the account exists
            logger.exception('Password reset email failed for user id %s', user.pk)

    return Response({'message': GENERIC_SENT})


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([PasswordResetThrottle])
def password_reset_confirm(request):
    uid = str(request.data.get('uid', ''))
    token = str(request.data.get('token', ''))
    new_password = str(request.data.get('new_password', ''))

    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)), is_active=True)
    except (User.DoesNotExist, ValueError, TypeError, OverflowError):
        user = None
    if user is None or not default_token_generator.check_token(user, token):
        return Response({'error': INVALID_LINK}, status=400)

    if len(new_password) < MIN_PASSWORD_LENGTH:
        return Response({'error': f'Password must be at least {MIN_PASSWORD_LENGTH} characters.'}, status=400)

    user.set_password(new_password)
    user.save(update_fields=['password'])
    return Response({'message': 'Your password has been reset. You can sign in now.'})

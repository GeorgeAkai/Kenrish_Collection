import json
import os
import random
import string

from api.notifications import send_reservation_email
from app1 import notify
from datetime import timedelta, date
from decimal import Decimal

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.signals import user_logged_in
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Sum, Count, Q, F
from django.db.models.functions import TruncDate, TruncWeek, TruncMonth
from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes, parser_classes, throttle_classes
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.permissions import AllowAny, IsAuthenticated, IsAdminUser
from rest_framework.response import Response
from rest_framework.pagination import PageNumberPagination
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken


class AuthRateThrottle(AnonRateThrottle):
    rate = '5/min'
    scope = 'auth'


class ChatbotRateThrottle(AnonRateThrottle):
    rate = '20/min'
    scope = 'chatbot'

from app1.models import (
    Product, Handbag, Clothes,
    Rating, HandbagRating, ClothesRating,
    Wishlist, Service, GalleryImage, GalleryLike, Offer, HolidayBanner,
    InventoryTransaction, Sale, CashFlow, Expense, UserProfile,
    Invoice, InvoiceItem, SalePayment, Reservation, Order, OrderItem, SlotConfiguration,
    PasswordChangeCode, ClothesCategory, ServiceSale, ServiceSalePayment, ActivityLog, CustomerReview, AuditEntry, RecurringExpense, Employee, Customer, WEEKDAYS,
)

from api.activity import log_event, activity_stats, client_ip
from app1.audit import record_audit
from app1.customers import confirm_customer_link
from api.customers import customer_profile, customer_rows, resolve_customer_ref
from app1.customers import normalize_phone
from app1.recurring import post_all_due
from app1.inventory import (
    add_stock, edit_sale as _edit_sale, record_sale as _record_sale, InsufficientStockError, SaleError,
    add_payment as _add_payment, edit_payment as _edit_payment, delete_payment as _delete_payment,
    set_collected as _set_collected, cancel_sale as _cancel_sale,
)
from app1.service_payments import (
    add_service_payment as _add_service_payment, edit_service_payment as _edit_service_payment,
    delete_service_payment as _delete_service_payment,
)
from chatbot.ai_service import build_system_prompt
from api.analytics import (
    sales_summary as _sales_summary, top_sellers as _top_sellers,
    inventory_alerts as _inventory_alerts, stock_value as _stock_value,
    sales_trend as _sales_trend, cash_flow_trend as _cash_flow_trend,
    expenses_breakdown as _expenses_breakdown,
    inventory_summary as _inventory_summary,
    shop_breakdown as _shop_breakdown, active_bookings_count as _active_bookings_count,
    clean_shop as _clean_shop, stock_breakdown as _stock_breakdown, credit_summary as _credit_summary,
    transactions as _transactions,
)

from .serializers import (
    HolidayBannerSerializer,
    RegisterSerializer, UserSerializer,
    ProductListSerializer, ProductDetailSerializer, ProductAdminSerializer,
    HandbagListSerializer, HandbagDetailSerializer, HandbagAdminSerializer,
    ClothesListSerializer, ClothesDetailSerializer, ClothesAdminSerializer,
    ServiceSerializer, ServiceAdminSerializer, ServiceAdminListSerializer,
    GalleryImageSerializer, GalleryAdminSerializer,
    OfferSerializer, OfferAdminSerializer,
    WishlistSerializer, SaleSerializer, ExpenseSerializer,
    AdminUserSerializer,
    InvoiceListSerializer, InvoiceDetailSerializer, InvoiceItemCreateSerializer,
    ReservationSerializer, ReservationAdminSerializer,
    OrderSerializer, OrderCreateSerializer,
    SlotConfigurationSerializer,
    UserProfileSerializer, UserProfileUpdateSerializer,
    ClothesCategorySerializer, ServiceSaleSerializer, ActivityLogSerializer, SaleEditSerializer, AuditEntrySerializer, RecurringExpenseSerializer, EmployeeSerializer,
    CustomerReviewSerializer,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

class StandardPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100


def _period_filter(qs, period, date_field='created_at'):
    today = timezone.localdate()
    if period == 'today':
        return qs.filter(**{f'{date_field}__date': today})
    elif period == 'week':
        return qs.filter(**{f'{date_field}__date__gte': today - timedelta(days=7)})
    elif period == 'month':
        return qs.filter(**{f'{date_field}__date__gte': today - timedelta(days=30)})
    return qs


# ---------------------------------------------------------------------------
# Auth endpoints (already existed, keep compatible)
# ---------------------------------------------------------------------------

@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def login_view(request):
    user = authenticate(
        request,
        username=request.data.get('username'),
        password=request.data.get('password'),
    )
    if user is None:
        log_event(request, 'login_failed', path=request.path, method='POST', status_code=401,
                  detail=f"tried: {str(request.data.get('username', ''))[:100]}")
        return Response({'detail': 'Invalid credentials.'}, status=status.HTTP_401_UNAUTHORIZED)
    user_logged_in.send(sender=user.__class__, request=request, user=user)
    log_event(request, 'login', user=user, path=request.path, method='POST', status_code=200)
    refresh = RefreshToken.for_user(user)
    return Response({'access': str(refresh.access_token), 'refresh': str(refresh)})


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def register_view(request):
    serializer = RegisterSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    user = serializer.save()
    log_event(request, 'register', user=user, path=request.path, method='POST', status_code=201)
    refresh = RefreshToken.for_user(user)
    return Response(
        {'access': str(refresh.access_token), 'refresh': str(refresh), 'user': UserSerializer(user).data},
        status=status.HTTP_201_CREATED,
    )


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def me_view(request):
    return Response(UserSerializer(request.user).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def change_password_request(request):
    current_password = request.data.get('current_password', '')
    new_password = request.data.get('new_password', '')

    if not current_password or not new_password:
        return Response({'error': 'Both fields are required.'}, status=400)

    user = authenticate(request, username=request.user.username, password=current_password)
    if user is None:
        return Response({'error': 'Current password is incorrect.'}, status=400)

    if len(new_password) < 8:
        return Response({'error': 'New password must be at least 8 characters.'}, status=400)

    if not user.email:
        return Response({'error': 'No email address on your account.'}, status=400)

    code = ''.join(random.choices(string.digits, k=6))
    expires_at = timezone.now() + timedelta(minutes=10)

    PasswordChangeCode.objects.update_or_create(
        user=user,
        defaults={'code': code, 'new_password': new_password, 'expires_at': expires_at},
    )

    send_mail(
        subject='Kenrish Collection: Password Change Code',
        message=(
            f'Hi {user.username},\n\n'
            f'Your password change verification code is:\n\n'
            f'  {code}\n\n'
            f'This code expires in 10 minutes.\n\n'
            f'If you did not request this, please ignore this email.\n\n'
            f'Kenrish Collection'
        ),
        from_email=None,
        recipient_list=[user.email],
        fail_silently=False,
    )

    masked = user.email[:2] + '***@' + user.email.split('@')[-1]
    return Response({'message': f'Code sent to {masked}.'})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def change_password_confirm(request):
    code = request.data.get('code', '').strip()
    if not code:
        return Response({'error': 'Code is required.'}, status=400)

    try:
        record = PasswordChangeCode.objects.get(user=request.user)
    except PasswordChangeCode.DoesNotExist:
        return Response({'error': 'No pending password change. Please start over.'}, status=400)

    if record.is_expired():
        record.delete()
        return Response({'error': 'Code has expired. Please start over.'}, status=400)

    if record.code != code:
        return Response({'error': 'Incorrect code.'}, status=400)

    request.user.set_password(record.new_password)
    request.user.save()
    record.delete()
    notify.password_changed(request.user)
    return Response({'message': 'Password changed successfully. Please log in again.'})


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def profile_view(request):
    profile, _ = UserProfile.objects.get_or_create(user=request.user)
    if request.method == 'GET':
        return Response(UserProfileSerializer(profile, context={'request': request}).data)

    serializer = UserProfileUpdateSerializer(profile, data=request.data, partial=True)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(UserProfileSerializer(profile, context={'request': request}).data)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_account(request):
    """
    Right-to-be-Forgotten pipeline:
      - Scrubs all personal identity data from the User and UserProfile rows.
      - Deletes personal activity (wishlist, ratings, likes).
      - Preserves Orders, Reservations, and Sale records, the FK now points
        to an anonymised User stub so revenue analytics remain intact.
    Admin accounts are blocked from self-deleting via this endpoint.
    """
    user = request.user
    if user.is_staff:
        return Response(
            {'error': 'Admin accounts cannot be self-deleted. Contact a superuser.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    uid = user.id

    # ── 1. Anonymise the User row ─────────────────────────────────────────
    user.username = f'deleted_{uid}'
    user.email = f'deleted_{uid}@kenrish.invalid'
    user.first_name = ''
    user.last_name = ''
    user.is_active = False
    user.set_unusable_password()
    user.save()

    # ── 2. Scrub profile PII ──────────────────────────────────────────────
    try:
        profile = user.userprofile
        if profile.avatar:
            profile.avatar.delete(save=False)  # remove file from storage
        profile.avatar = None
        profile.bio = ''
        profile.phone = ''
        profile.save()
    except UserProfile.DoesNotExist:
        pass

    # ── 3. Delete personal activity data (no analytics impact) ───────────
    Rating.objects.filter(user=user).delete()
    HandbagRating.objects.filter(user=user).delete()
    ClothesRating.objects.filter(user=user).delete()
    GalleryLike.objects.filter(user=user).delete()
    try:
        user.wishlist.delete()
    except Wishlist.DoesNotExist:
        pass

    # Orders, Reservations, and CashFlow rows are intentionally kept.
    # Their `customer` / `created_by` FKs now reference the anonymised stub,
    # so revenue totals and booking history remain available for analytics
    # while all personal identity data has been erased.

    return Response({'message': 'Your account has been anonymised and all personal data erased.'}, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# 1. Public Catalogue
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([AllowAny])
def product_list(request):
    qs = Product.objects.filter(is_published=True).order_by('-id')
    search = request.query_params.get('search', '').strip()
    if search:
        qs = qs.filter(name__icontains=search)
    paginator = StandardPagination()
    page = paginator.paginate_queryset(qs, request)
    serializer = ProductListSerializer(page, many=True, context={'request': request})
    return paginator.get_paginated_response(serializer.data)


def _hidden_from(request, obj):
    """Unpublished (staged) catalogue items are for staff only: customers get a 404,
    as if the item did not exist, on every customer-facing endpoint."""
    user = getattr(request, 'user', None)
    return not obj.is_published and not (user is not None and user.is_staff)


@api_view(['GET'])
@permission_classes([AllowAny])
def product_detail(request, pk):
    try:
        obj = Product.objects.get(pk=pk)
    except Product.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if _hidden_from(request, obj):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    log_event(request, 'product_view', path=request.path, object_type='product', object_id=obj.id, object_name=obj.name)
    return Response(ProductDetailSerializer(obj, context={'request': request}).data)


@api_view(['GET'])
@permission_classes([AllowAny])
def handbag_list(request):
    qs = Handbag.objects.filter(is_published=True).order_by('-id')
    search = request.query_params.get('search', '').strip()
    if search:
        qs = qs.filter(name__icontains=search)
    paginator = StandardPagination()
    page = paginator.paginate_queryset(qs, request)
    serializer = HandbagListSerializer(page, many=True, context={'request': request})
    return paginator.get_paginated_response(serializer.data)


@api_view(['GET'])
@permission_classes([AllowAny])
def handbag_detail(request, pk):
    try:
        obj = Handbag.objects.get(pk=pk)
    except Handbag.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if _hidden_from(request, obj):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    log_event(request, 'product_view', path=request.path, object_type='handbag', object_id=obj.id, object_name=obj.name)
    return Response(HandbagDetailSerializer(obj, context={'request': request}).data)


@api_view(['GET'])
@permission_classes([AllowAny])
def clothes_list(request):
    qs = Clothes.objects.filter(is_published=True).select_related('category').order_by('-id')
    search = request.query_params.get('search', '').strip()
    if search:
        qs = qs.filter(name__icontains=search)
    category = request.query_params.get('category', '').strip()
    if category:
        qs = qs.filter(category__slug=category)
    paginator = StandardPagination()
    page = paginator.paginate_queryset(qs, request)
    serializer = ClothesListSerializer(page, many=True, context={'request': request})
    return paginator.get_paginated_response(serializer.data)


@api_view(['GET'])
@permission_classes([AllowAny])
def clothes_category_list(request):
    return Response(ClothesCategorySerializer(ClothesCategory.objects.all(), many=True).data)


@api_view(['GET'])
@permission_classes([AllowAny])
def clothes_detail(request, pk):
    try:
        obj = Clothes.objects.get(pk=pk)
    except Clothes.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if _hidden_from(request, obj):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    log_event(request, 'product_view', path=request.path, object_type='clothes', object_id=obj.id, object_name=obj.name)
    return Response(ClothesDetailSerializer(obj, context={'request': request}).data)


# ---------------------------------------------------------------------------
# 2. Home
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([AllowAny])
def home_view(request):
    ctx = {'request': request}
    featured_products = Product.objects.filter(is_published=True).order_by('-is_featured', '-average_rating', '-id')[:8]
    featured_handbags = Handbag.objects.filter(is_published=True).order_by('-average_rating', '-id')[:5]
    featured_clothes = Clothes.objects.filter(is_published=True).order_by('-average_rating', '-id')[:5]
    offers = _active_offers_qs().order_by('-created_at')
    return Response({
        'featured_products': ProductListSerializer(featured_products, many=True, context=ctx).data,
        'featured_handbags': HandbagListSerializer(featured_handbags, many=True, context=ctx).data,
        'featured_clothes': ClothesListSerializer(featured_clothes, many=True, context=ctx).data,
        'offers': OfferSerializer(offers, many=True, context=ctx).data,
    })


# ---------------------------------------------------------------------------
# 3. Services
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([AllowAny])
def service_list(request):
    qs = Service.objects.all()
    return Response(ServiceSerializer(qs, many=True, context={'request': request}).data)


@api_view(['GET'])
@permission_classes([AllowAny])
def service_detail(request, pk):
    try:
        obj = Service.objects.get(pk=pk)
    except Service.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    log_event(request, 'product_view', path=request.path, object_type='service', object_id=obj.id, object_name=obj.name)
    return Response(ServiceSerializer(obj, context={'request': request}).data)


# ---------------------------------------------------------------------------
# 4. Gallery
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([AllowAny])
def gallery_list(request):
    qs = GalleryImage.objects.all().order_by('-uploaded_at')
    shop = request.query_params.get('shop')
    if shop:
        qs = qs.filter(shop=shop)
    return Response(GalleryImageSerializer(qs, many=True, context={'request': request}).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def gallery_like(request, pk):
    try:
        image = GalleryImage.objects.get(pk=pk)
    except GalleryImage.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    like, created = GalleryLike.objects.get_or_create(user=request.user, gallery_image=image)
    if not created:
        like.delete()
        liked = False
    else:
        liked = True
    return Response({'liked': liked, 'like_count': image.likes.count()})


# ---------------------------------------------------------------------------
# 5. Offers
# ---------------------------------------------------------------------------

def _active_offers_qs():
    # Offer has no expiry field (no valid_until) -- every row is "active"
    # until an admin deletes it. Kept as a named helper so offer_list/
    # home_view share one definition of "active" if that ever changes.
    return Offer.objects.all()


@api_view(['GET'])
@permission_classes([AllowAny])
def offer_list(request):
    qs = _active_offers_qs().order_by('-created_at')
    return Response(OfferSerializer(qs, many=True, context={'request': request}).data)


# ---------------------------------------------------------------------------
# 6. Ratings
# ---------------------------------------------------------------------------

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def rate_product(request, pk):
    try:
        product = Product.objects.get(pk=pk)
    except Product.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if _hidden_from(request, product):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    value = request.data.get('value')
    if value is None:
        return Response({'detail': 'value is required.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        value = int(value)
        if not 1 <= value <= 5:
            raise ValueError
    except (ValueError, TypeError):
        return Response({'detail': 'value must be an integer between 1 and 5.'}, status=status.HTTP_400_BAD_REQUEST)
    rating, _ = Rating.objects.update_or_create(
        product=product, user=request.user,
        defaults={'value': value},
    )
    product.update_average_rating()
    product.refresh_from_db()
    return Response({'average_rating': product.average_rating})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def rate_handbag(request, pk):
    try:
        handbag = Handbag.objects.get(pk=pk)
    except Handbag.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if _hidden_from(request, handbag):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    value = request.data.get('rating')
    if value is None:
        return Response({'detail': 'rating is required.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        value = int(value)
        if not 1 <= value <= 5:
            raise ValueError
    except (ValueError, TypeError):
        return Response({'detail': 'rating must be an integer between 1 and 5.'}, status=status.HTTP_400_BAD_REQUEST)
    rating, _ = HandbagRating.objects.update_or_create(
        handbag=handbag, user=request.user,
        defaults={'rating': value},
    )
    handbag.update_average_rating()
    handbag.refresh_from_db()
    return Response({'average_rating': handbag.average_rating})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def rate_clothes(request, pk):
    try:
        clothes = Clothes.objects.get(pk=pk)
    except Clothes.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if _hidden_from(request, clothes):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    value = request.data.get('rating')
    if value is None:
        return Response({'detail': 'rating is required.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        value = int(value)
        if not 1 <= value <= 5:
            raise ValueError
    except (ValueError, TypeError):
        return Response({'detail': 'rating must be an integer between 1 and 5.'}, status=status.HTTP_400_BAD_REQUEST)
    rating, _ = ClothesRating.objects.update_or_create(
        clothes=clothes, user=request.user,
        defaults={'rating': value},
    )
    clothes.update_average_rating()
    clothes.refresh_from_db()
    return Response({'average_rating': clothes.average_rating})


# ---------------------------------------------------------------------------
# 7. Wishlist
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def wishlist_view(request):
    wishlist, _ = Wishlist.objects.get_or_create(user=request.user)
    return Response(WishlistSerializer(wishlist, context={'request': request}).data)


@api_view(['POST', 'DELETE'])
@permission_classes([IsAuthenticated])
def wishlist_product(request, pk):
    try:
        product = Product.objects.get(pk=pk)
    except Product.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    # Removing still works after an item is unpublished; adding does not.
    if request.method == 'POST' and _hidden_from(request, product):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    wishlist, _ = Wishlist.objects.get_or_create(user=request.user)
    if request.method == 'POST':
        wishlist.products.add(product)
        return Response({'detail': 'Product added to wishlist.'})
    else:
        wishlist.products.remove(product)
        return Response({'detail': 'Product removed from wishlist.'})


@api_view(['POST', 'DELETE'])
@permission_classes([IsAuthenticated])
def wishlist_handbag(request, pk):
    try:
        handbag = Handbag.objects.get(pk=pk)
    except Handbag.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    # Removing still works after an item is unpublished; adding does not.
    if request.method == 'POST' and _hidden_from(request, handbag):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    wishlist, _ = Wishlist.objects.get_or_create(user=request.user)
    if request.method == 'POST':
        wishlist.handbags.add(handbag)
        return Response({'detail': 'Handbag added to wishlist.'})
    else:
        wishlist.handbags.remove(handbag)
        return Response({'detail': 'Handbag removed from wishlist.'})


@api_view(['POST', 'DELETE'])
@permission_classes([IsAuthenticated])
def wishlist_clothes(request, pk):
    try:
        clothes = Clothes.objects.get(pk=pk)
    except Clothes.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    # Removing still works after an item is unpublished; adding does not.
    if request.method == 'POST' and _hidden_from(request, clothes):
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    wishlist, _ = Wishlist.objects.get_or_create(user=request.user)
    if request.method == 'POST':
        wishlist.clothes.add(clothes)
        return Response({'detail': 'Clothes added to wishlist.'})
    else:
        wishlist.clothes.remove(clothes)
        return Response({'detail': 'Clothes removed from wishlist.'})


# ---------------------------------------------------------------------------
# 8. Admin Catalogue CRUD
# ---------------------------------------------------------------------------

@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_product_list(request):
    if request.method == 'GET':
        qs = Product.objects.all().order_by('-id')
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(
            ProductDetailSerializer(page, many=True, context={'request': request}).data
        )
    serializer = ProductAdminSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_product_detail(request, pk):
    try:
        obj = Product.objects.get(pk=pk)
    except Product.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(ProductDetailSerializer(obj, context={'request': request}).data)
    elif request.method == 'PATCH':
        serializer = ProductAdminSerializer(obj, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(serializer.data)
    else:
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_handbag_list(request):
    if request.method == 'GET':
        qs = Handbag.objects.all().order_by('-id')
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(
            HandbagDetailSerializer(page, many=True, context={'request': request}).data
        )
    serializer = HandbagAdminSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_handbag_detail(request, pk):
    try:
        obj = Handbag.objects.get(pk=pk)
    except Handbag.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(HandbagDetailSerializer(obj, context={'request': request}).data)
    elif request.method == 'PATCH':
        serializer = HandbagAdminSerializer(obj, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(serializer.data)
    else:
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_clothes_list(request):
    if request.method == 'GET':
        qs = Clothes.objects.select_related('category').order_by('-id')
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(
            ClothesDetailSerializer(page, many=True, context={'request': request}).data
        )
    serializer = ClothesAdminSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_clothes_detail(request, pk):
    try:
        obj = Clothes.objects.get(pk=pk)
    except Clothes.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(ClothesDetailSerializer(obj, context={'request': request}).data)
    elif request.method == 'PATCH':
        serializer = ClothesAdminSerializer(obj, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(serializer.data)
    else:
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# 8a. Admin, clothes categories (Men / Women / Kids / ...)
# ---------------------------------------------------------------------------

@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_clothes_category_list(request):
    if request.method == 'GET':
        return Response(ClothesCategorySerializer(ClothesCategory.objects.all(), many=True).data)
    serializer = ClothesCategorySerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_clothes_category_detail(request, pk):
    try:
        obj = ClothesCategory.objects.get(pk=pk)
    except ClothesCategory.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(ClothesCategorySerializer(obj).data)
    if request.method == 'PATCH':
        serializer = ClothesCategorySerializer(obj, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(serializer.data)
    count = obj.clothes.count()
    if count:
        return Response(
            {'detail': f'"{obj.name}" still has {count} item{"s" if count != 1 else ""}. '
                       'Move or delete them first.'},
            status=status.HTTP_409_CONFLICT,
        )
    obj.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# 8b. Admin, move a catalogue item between categories
# ---------------------------------------------------------------------------

_CATALOGUE_MODEL_MAP = {'product': Product, 'handbag': Handbag, 'clothes': Clothes}
_CATALOGUE_DETAIL_SERIALIZER = {
    'product': ProductDetailSerializer,
    'handbag': HandbagDetailSerializer,
    'clothes': ClothesDetailSerializer,
}


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_move_catalogue_item(request, item_type, pk):
    """
    Move a catalogue item from one category to another
    (e.g. Product → Handbag / Clothes).

    Copies the shared catalogue fields (name, description, pricing, stock,
    rating, image) into a fresh row of the target model, then deletes the
    original. The stored image file is reused, Django keeps the file on
    delete, so the new row points at the same media path.

    Note: category-specific history tied to the source row (ratings, past
    inventory transactions and sales) is removed along with it, since those
    FKs cascade on delete.
    """
    source_model = _CATALOGUE_MODEL_MAP.get(item_type)
    target_type = request.data.get('target_type')
    target_model = _CATALOGUE_MODEL_MAP.get(target_type)

    if source_model is None:
        return Response({'detail': 'Invalid item_type.'}, status=status.HTTP_400_BAD_REQUEST)
    if target_model is None:
        return Response({'detail': 'target_type must be product, handbag, or clothes.'},
                        status=status.HTTP_400_BAD_REQUEST)
    if item_type == target_type:
        return Response({'detail': 'Item is already in that category.'},
                        status=status.HTTP_400_BAD_REQUEST)

    try:
        source = source_model.objects.get(pk=pk)
    except source_model.DoesNotExist:
        return Response({'detail': 'Item not found.'}, status=status.HTTP_404_NOT_FOUND)

    from django.db import transaction as db_tx
    with db_tx.atomic():
        target = target_model(
            name=source.name,
            description=source.description,
            price=source.price,
            cost_price=source.cost_price,
            stock_quantity=source.stock_quantity,
            reorder_level=source.reorder_level,
            is_published=source.is_published,
            average_rating=source.average_rating,
        )
        # Reuse the existing stored file; Django won't delete it on source.delete().
        if source.image:
            target.image = source.image.name
        target.save()
        source.delete()

    return Response(
        _CATALOGUE_DETAIL_SERIALIZER[target_type](target, context={'request': request}).data,
        status=status.HTTP_201_CREATED,
    )


# ---------------------------------------------------------------------------
# 9. Admin Services / Gallery / Offers
# ---------------------------------------------------------------------------

@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_service_list(request):
    if request.method == 'GET':
        qs = Service.objects.all()
        return Response(ServiceAdminListSerializer(qs, many=True, context={'request': request}).data)
    serializer = ServiceAdminSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_service_detail(request, pk):
    try:
        obj = Service.objects.get(pk=pk)
    except Service.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(ServiceAdminListSerializer(obj, context={'request': request}).data)
    if request.method == 'DELETE':
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = ServiceAdminSerializer(obj, data=request.data, partial=True)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_gallery_list(request):
    if request.method == 'GET':
        qs = GalleryImage.objects.all().order_by('-uploaded_at')
        shop = request.query_params.get('shop')
        if shop:
            qs = qs.filter(shop=shop)
        return Response(GalleryImageSerializer(qs, many=True, context={'request': request}).data)
    serializer = GalleryAdminSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_gallery_detail(request, pk):
    try:
        obj = GalleryImage.objects.get(pk=pk)
    except GalleryImage.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(GalleryImageSerializer(obj, context={'request': request}).data)
    elif request.method == 'PATCH':
        serializer = GalleryAdminSerializer(obj, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(serializer.data)
    else:
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_offer_list(request):
    if request.method == 'GET':
        qs = Offer.objects.all().order_by('-created_at')
        return Response(OfferSerializer(qs, many=True, context={'request': request}).data)
    serializer = OfferAdminSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['DELETE'])
@permission_classes([IsAdminUser])
def admin_offer_delete(request, pk):
    try:
        obj = Offer.objects.get(pk=pk)
    except Offer.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    obj.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET'])
@permission_classes([AllowAny])
def holiday_banner_current(request):
    """{"banner": the holiday banner running today (Nairobi date), or null}."""
    banner = HolidayBanner.current()
    return Response({'banner': HolidayBannerSerializer(banner, context={'request': request}).data if banner else None})


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_holiday_banner_list(request):
    if request.method == 'GET':
        qs = HolidayBanner.objects.all()
        return Response(HolidayBannerSerializer(qs, many=True, context={'request': request}).data)
    serializer = HolidayBannerSerializer(data=request.data, context={'request': request})
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def admin_holiday_banner_detail(request, pk):
    banner = get_object_or_404(HolidayBanner, pk=pk)
    if request.method == 'DELETE':
        if banner.image:
            banner.image.delete(save=False)
        banner.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = HolidayBannerSerializer(banner, data=request.data, partial=True, context={'request': request})
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data)


# ---------------------------------------------------------------------------
# 10. Admin Inventory
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_inventory_list(request):
    items = []
    for p in Product.objects.all():
        items.append({
            'id': p.id, 'name': p.name, 'item_type': 'product',
            'stock_quantity': p.stock_quantity, 'reorder_level': p.reorder_level,
            'cost_price': p.cost_price, 'price': p.price, 'max_price': None,
            'is_low_stock': p.is_low_stock, 'inventory_value': p.inventory_value,
        })
    for h in Handbag.objects.all():
        items.append({
            'id': h.id, 'name': h.name, 'item_type': 'handbag',
            'stock_quantity': h.stock_quantity, 'reorder_level': h.reorder_level,
            'cost_price': h.cost_price, 'price': h.price, 'max_price': h.max_price,
            'is_low_stock': h.is_low_stock, 'inventory_value': h.inventory_value,
        })
    for c in Clothes.objects.all():
        items.append({
            'id': c.id, 'name': c.name, 'item_type': 'clothes',
            'stock_quantity': c.stock_quantity, 'reorder_level': c.reorder_level,
            'cost_price': c.cost_price, 'price': c.price, 'max_price': c.max_price,
            'is_low_stock': c.is_low_stock, 'inventory_value': c.inventory_value,
        })
    return Response(items)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_inventory_summary(request):
    """Live numbers for the Inventory dashboard cards. ?shop=beauty|fashion (anything else = both shops)."""
    return Response(_inventory_summary(_clean_shop(request.query_params.get('shop'))))


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_add_stock(request):
    item_type = request.data.get('item_type')
    item_id = request.data.get('item_id')
    quantity = request.data.get('quantity')
    unit_cost = request.data.get('unit_cost', 0)

    if not all([item_type, item_id, quantity]):
        return Response({'detail': 'item_type, item_id, quantity are required.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        quantity = int(quantity)
        unit_cost = float(unit_cost)
    except (ValueError, TypeError):
        return Response({'detail': 'Invalid quantity or unit_cost.'}, status=status.HTTP_400_BAD_REQUEST)

    if quantity <= 0 or quantity > 100000:
        return Response({'detail': 'Quantity must be between 1 and 100,000.'}, status=status.HTTP_400_BAD_REQUEST)
    if unit_cost < 0:
        return Response({'detail': 'Unit cost cannot be negative.'}, status=status.HTTP_400_BAD_REQUEST)

    if item_type == 'product':
        try:
            item = Product.objects.get(pk=item_id)
        except Product.DoesNotExist:
            return Response({'detail': 'Product not found.'}, status=status.HTTP_404_NOT_FOUND)
    elif item_type == 'handbag':
        try:
            item = Handbag.objects.get(pk=item_id)
        except Handbag.DoesNotExist:
            return Response({'detail': 'Handbag not found.'}, status=status.HTTP_404_NOT_FOUND)
    elif item_type == 'clothes':
        try:
            item = Clothes.objects.get(pk=item_id)
        except Clothes.DoesNotExist:
            return Response({'detail': 'Clothes not found.'}, status=status.HTTP_404_NOT_FOUND)
    else:
        return Response({'detail': 'item_type must be product, handbag, or clothes.'}, status=status.HTTP_400_BAD_REQUEST)

    new_price = request.data.get('new_price')
    notes = request.data.get('notes', '')
    item.cost_price = unit_cost
    add_stock(item, quantity=quantity, unit_cost=unit_cost, actor=request.user,
              notes=notes, new_price=float(new_price) if new_price else None)
    item.refresh_from_db()
    return Response({'detail': f'Added {quantity} units to {item.name}.', 'stock_quantity': item.stock_quantity})


_PAYMENT_METHODS = {code for code, _ in Sale._meta.get_field('payment_method').choices}


def _past_datetime(value, what):
    """An ISO date-time that is not in the future, or ValueError with a message for the admin."""
    when = parse_datetime(str(value or ''))
    if when is None:
        raise ValueError(f'Invalid {what}.')
    if timezone.is_naive(when):
        when = timezone.make_aware(when)
    if when > timezone.now() + timedelta(minutes=5):
        raise ValueError(f'The {what} cannot be in the future.')
    return when


def _payment_method(value):
    if value not in _PAYMENT_METHODS:
        raise ValueError('Payment method must be cash, mpesa, card or other.')
    return value


def _sale_payment_and_date(data):
    """Read payment_method and sold_at from a request, if sent. Returns a dict of the valid ones;
    raises ValueError with a message for the admin when either is wrong."""
    out = {}
    if 'payment_method' in data:
        out['payment_method'] = _payment_method(data['payment_method'])
    if 'sold_at' in data:
        out['sold_at'] = _past_datetime(data['sold_at'], 'sale date')
    return out


def _amount(value):
    try:
        amount = Decimal(str(value))
    except (ArithmeticError, ValueError, TypeError):
        raise ValueError('Invalid amount.')
    if not amount.is_finite():
        raise ValueError('Invalid amount.')
    return amount


def _flag(value):
    """JSON true/false, or the strings a form might send."""
    return value if isinstance(value, bool) else str(value).lower() in ('1', 'true', 'yes', 'on')


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_record_sale(request):
    item_type = request.data.get('item_type')
    item_id = request.data.get('item_id')
    quantity = request.data.get('quantity')
    unit_price = request.data.get('unit_price')
    customer_name = request.data.get('customer_name', '')
    customer_phone = request.data.get('customer_phone', '')

    if not all([item_type, item_id, quantity, unit_price]):
        return Response({'detail': 'item_type, item_id, quantity, unit_price are required.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        quantity = int(quantity)
        unit_price = float(unit_price)
    except (ValueError, TypeError):
        return Response({'detail': 'Invalid quantity or unit_price.'}, status=status.HTTP_400_BAD_REQUEST)

    if item_type == 'product':
        try:
            item = Product.objects.get(pk=item_id)
        except Product.DoesNotExist:
            return Response({'detail': 'Product not found.'}, status=status.HTTP_404_NOT_FOUND)
    elif item_type == 'handbag':
        try:
            item = Handbag.objects.get(pk=item_id)
        except Handbag.DoesNotExist:
            return Response({'detail': 'Handbag not found.'}, status=status.HTTP_404_NOT_FOUND)
    elif item_type == 'clothes':
        try:
            item = Clothes.objects.get(pk=item_id)
        except Clothes.DoesNotExist:
            return Response({'detail': 'Clothes not found.'}, status=status.HTTP_404_NOT_FOUND)
    else:
        return Response({'detail': 'item_type must be product, handbag, or clothes.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        extra = _sale_payment_and_date(request.data)
        if request.data.get('amount_paid') not in (None, ''):
            extra['amount_paid'] = _amount(request.data['amount_paid'])
        if 'collected' in request.data:
            extra['collected'] = _flag(request.data['collected'])
    except ValueError as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    try:
        sale = _record_sale(item, quantity=quantity, unit_price=unit_price, actor=request.user,
                            customer_name=customer_name, customer_phone=customer_phone, **extra)
    except (InsufficientStockError, SaleError) as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(SaleSerializer(sale).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH'])
@permission_classes([IsAdminUser])
def admin_sale_detail(request, pk):
    sale = get_object_or_404(Sale, pk=pk)
    data = request.data
    if {'item_id', 'item_type', 'product', 'handbag', 'clothes'} & set(data):
        return Response({'detail': 'The item of a sale cannot be changed. Delete the sale and record a new one.'},
                        status=status.HTTP_400_BAD_REQUEST)
    try:
        changes = {}
        if 'quantity' in data:
            changes['quantity'] = int(data['quantity'])
            if changes['quantity'] < 1:
                raise ValueError('quantity')
        if 'unit_price' in data:
            changes['unit_price'] = Decimal(str(data['unit_price']))
            if not changes['unit_price'].is_finite() or changes['unit_price'] < 0:
                raise ValueError('unit_price')
    except (ValueError, TypeError, ArithmeticError):
        return Response({'detail': 'Invalid quantity or unit_price.'}, status=status.HTTP_400_BAD_REQUEST)
    for field in ('customer_name', 'customer_phone'):
        if field in data:
            changes[field] = str(data[field])
    try:
        changes.update(_sale_payment_and_date(data))
    except ValueError as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    try:
        sale = _edit_sale(sale, request.user, **changes)
    except (InsufficientStockError, SaleError) as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(SaleSerializer(sale).data)


def _sale_response(sale_id, code=status.HTTP_200_OK):
    """The sale as it now stands, re-read so amounts and payments are current."""
    return Response(SaleSerializer(Sale.objects.prefetch_related('payments').get(pk=sale_id)).data, status=code)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_sale_payments(request, pk):
    """Record a deposit or installment: {amount, method?, paid_at?, note?}. Returns the updated sale."""
    sale = get_object_or_404(Sale, pk=pk)
    data = request.data
    try:
        amount = _amount(data.get('amount'))
        method = _payment_method(data.get('method', 'cash'))
        paid_at = _past_datetime(data['paid_at'], 'payment date') if data.get('paid_at') else None
        _add_payment(sale, amount, request.user, method=method, paid_at=paid_at, note=str(data.get('note', ''))[:255])
    except (ValueError, SaleError) as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return _sale_response(sale.pk, status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_sale_payment_detail(request, pk, payment_pk):
    """Correct (PATCH amount/method/paid_at/note) or remove (DELETE) a payment. Returns the updated sale."""
    payment = get_object_or_404(SalePayment.objects.select_related('sale'), pk=payment_pk, sale_id=pk)
    if request.method == 'DELETE':
        _delete_payment(payment, request.user)
        return _sale_response(pk)
    data = request.data
    try:
        changes = {}
        if 'amount' in data:
            changes['amount'] = _amount(data['amount'])
        if 'method' in data:
            changes['method'] = _payment_method(data['method'])
        if 'paid_at' in data:
            changes['paid_at'] = _past_datetime(data['paid_at'], 'payment date')
        if 'note' in data:
            changes['note'] = str(data['note'])[:255]
        _edit_payment(payment, request.user, **changes)
    except (ValueError, SaleError) as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return _sale_response(pk)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_sale_collect(request, pk):
    """{collected: true} when the customer picks the item up (false undoes a mistake)."""
    sale = get_object_or_404(Sale, pk=pk)
    try:
        _set_collected(sale, request.user, _flag(request.data.get('collected', True)))
    except SaleError as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return _sale_response(sale.pk)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_sale_cancel(request, pk):
    """The customer backed out: the item goes back into stock. {refund: true} also removes what they paid."""
    sale = get_object_or_404(Sale, pk=pk)
    try:
        _cancel_sale(sale, request.user, refund=_flag(request.data.get('refund', False)))
    except SaleError as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return _sale_response(sale.pk)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_sale_balances(request):
    """Open credit and installment sales: money still owed, or items set aside and not yet collected.
    ?shop=beauty|fashion. Oldest first, since those are the ones to chase."""
    qs = (Sale.objects.filter(cancelled_at__isnull=True)
          .filter(Q(amount_paid__lt=F('total_amount')) | Q(collected=False))
          .select_related('product', 'handbag', 'clothes', 'created_by').prefetch_related('payments', 'edits')
          .order_by('created_at'))
    shop = _clean_shop(request.query_params.get('shop'))
    if shop == 'beauty':
        qs = qs.filter(product__isnull=False)
    elif shop == 'fashion':
        qs = qs.filter(Q(handbag__isnull=False) | Q(clothes__isnull=False))
    sales = list(qs)
    owing = [s for s in sales if s.balance > 0]
    return Response({
        'results': SaleSerializer(sales, many=True).data,
        'total_owed': f"{sum((s.balance for s in owing), Decimal('0')):.2f}",
        'owing_count': len(owing),
        'uncollected_count': sum(not s.collected for s in sales),
    })


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_sale_edits(request, pk):
    sale = get_object_or_404(Sale, pk=pk)
    return Response(SaleEditSerializer(sale.edits.all(), many=True).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_sales_list(request):
    qs = Sale.objects.select_related('product', 'handbag', 'clothes', 'created_by').prefetch_related('payments').order_by('-created_at')
    date_from = request.query_params.get('date_from')
    date_to = request.query_params.get('date_to')
    category = request.query_params.get('category')
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)
    if category == 'product':
        qs = qs.filter(product__isnull=False)
    elif category == 'handbag':
        qs = qs.filter(handbag__isnull=False)
    elif category == 'clothes':
        qs = qs.filter(clothes__isnull=False)
    paginator = StandardPagination()
    page = paginator.paginate_queryset(qs, request)
    return paginator.get_paginated_response(SaleSerializer(page, many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_expenses(request):
    if request.method == 'POST':
        serializer = ExpenseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        expense = serializer.save(created_by=request.user)
        return Response(ExpenseSerializer(expense).data, status=status.HTTP_201_CREATED)
    post_all_due()  # no scheduler: bring this month's recurring entries up to date when the page is opened
    qs = Expense.objects.all()
    params = request.query_params
    shop = params.get('shop')
    if shop == 'shared':
        qs = qs.filter(shop__isnull=True)
    elif shop in ('beauty', 'fashion'):
        qs = qs.filter(shop=shop)
    if params.get('category'):
        qs = qs.filter(category=params['category'])
    if params.get('date_from'):
        qs = qs.filter(date_purchased__gte=params['date_from'])
    if params.get('date_to'):
        qs = qs.filter(date_purchased__lte=params['date_to'])
    qs = qs.order_by('-date_purchased', '-id')
    return Response({
        'results': ExpenseSerializer(qs, many=True).data,
        'count': qs.count(),
        'pending_count': qs.filter(amount__isnull=True).count(),
        'total': f"{(qs.aggregate(total=Sum('amount'))['total'] or Decimal('0')):.2f}",
    })


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_expense_detail(request, pk):
    expense = get_object_or_404(Expense, pk=pk)
    before = dict(ExpenseSerializer(expense).data)
    for key in ('id', 'created_at', 'is_pending', 'recurring'):
        before.pop(key)
    if request.method == 'DELETE':
        with transaction.atomic():
            record_audit(request.user, 'expense', expense, 'delete', before)
            expense.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = ExpenseSerializer(expense, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        expense = serializer.save()
        after = dict(ExpenseSerializer(expense).data)
        for key in ('id', 'created_at', 'is_pending', 'recurring'):
            after.pop(key)
        if after != before:
            record_audit(request.user, 'expense', expense, 'edit', before, after)
    return Response(ExpenseSerializer(expense).data)


def _template_snapshot(template):
    data = dict(RecurringExpenseSerializer(template).data)
    data.pop('id')
    data.pop('created_at')
    return data


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_recurring_expenses(request):
    if request.method == 'POST':
        serializer = RecurringExpenseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        template = serializer.save(created_by=request.user)
        post_all_due()
        return Response(RecurringExpenseSerializer(template).data, status=status.HTTP_201_CREATED)
    return Response(RecurringExpenseSerializer(RecurringExpense.objects.all(), many=True).data)


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_recurring_expense_detail(request, pk):
    template = get_object_or_404(RecurringExpense, pk=pk)
    before = _template_snapshot(template)
    if request.method == 'DELETE':
        with transaction.atomic():
            record_audit(request.user, 'recurring_expense', template, 'delete', before)
            template.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = RecurringExpenseSerializer(template, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        template = serializer.save()
        after = _template_snapshot(template)
        if after != before:
            record_audit(request.user, 'recurring_expense', template, 'edit', before, after)
    post_all_due()
    return Response(RecurringExpenseSerializer(template).data)


def _employee_snapshot(employee):
    data = dict(EmployeeSerializer(employee).data)
    for key in ('id', 'created_at', 'off_days', 'is_active', 'works_today'):
        data.pop(key)
    return data


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_employees(request):
    if request.method == 'POST':
        serializer = EmployeeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        employee = serializer.save(created_by=request.user)
        post_all_due()
        return Response(EmployeeSerializer(employee).data, status=status.HTTP_201_CREATED)
    post_all_due()
    return Response(EmployeeSerializer(Employee.objects.prefetch_related('service_links__service'), many=True).data)


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_employee_detail(request, pk):
    employee = get_object_or_404(Employee, pk=pk)
    before = _employee_snapshot(employee)
    if request.method == 'DELETE':
        with transaction.atomic():
            record_audit(request.user, 'employee', employee, 'delete', before)
            employee.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = EmployeeSerializer(employee, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        employee = serializer.save()
        after = _employee_snapshot(employee)
        if after != before:
            record_audit(request.user, 'employee', employee, 'edit', before, after)
    post_all_due()
    return Response(EmployeeSerializer(employee).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_employee_dashboard(request):
    """Who is working today, who is off, what payroll costs and how many people each shop has."""
    post_all_due()
    today = timezone.localdate()
    day = WEEKDAYS[today.weekday()]
    active = [e for e in Employee.objects.all() if e.is_active_on(today)]
    card = lambda e: {'id': e.id, 'name': e.name, 'shop': e.shop, 'shift': e.schedule.get(day)}
    payroll = sum((e.monthly_salary for e in active), Decimal('0'))
    return Response({
        'on_shift_today': [card(e) for e in active if e.schedule.get(day)],
        'off_today': [card(e) for e in active if not e.schedule.get(day)],
        'total_monthly_payroll': f'{payroll:.2f}',
        'headcount': {
            'beauty': sum(e.shop == 'beauty' for e in active),
            'fashion': sum(e.shop == 'fashion' for e in active),
            'both': sum(e.shop == 'both' for e in active),
            'total': len(active),
        },
    })


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_customers(request):
    """Every customer ranked by spend. ?shop=beauty|fashion and ?period=30d|90d|year|all (default all time)."""
    return Response(customer_rows(_clean_shop(request.query_params.get('shop')), request.query_params.get('period', 'all')))


@api_view(['GET', 'PATCH'])
@permission_classes([IsAdminUser])
def admin_customer_profile(request, kind, pk):
    """One customer's profile (GET), or a correction to their name or phone (PATCH, customers with a record only)."""
    found = resolve_customer_ref(kind, pk)
    if found is None:
        return Response({'detail': 'Customer not found.'}, status=status.HTTP_404_NOT_FOUND)
    customer, user = found
    if request.method == 'PATCH':
        if customer is None:
            return Response({'detail': 'This person has no purchase record to edit yet.'}, status=status.HTTP_400_BAD_REQUEST)
        before = {'name': customer.name, 'phone': customer.phone}
        name = str(request.data['name']).strip() if 'name' in request.data else customer.name
        phone = customer.phone
        if 'phone' in request.data:
            phone = normalize_phone(request.data['phone'])
            if not phone:
                return Response({'phone': ['Enter a valid Kenyan mobile number, e.g. 0712 345 678.']}, status=status.HTTP_400_BAD_REQUEST)
            if Customer.objects.filter(phone=phone).exclude(pk=customer.pk).exists():
                return Response({'phone': ['A customer with this number already exists.']}, status=status.HTTP_400_BAD_REQUEST)
        after = {'name': name, 'phone': phone}
        if after != before:
            with transaction.atomic():
                customer.name, customer.phone = name, phone
                customer.save(update_fields=['name', 'phone'])
                record_audit(request.user, 'customer', customer, 'edit', before, after)
        customer, user = resolve_customer_ref('customer', customer.pk)
    return Response(customer_profile(customer, user))


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_customer_link(request, pk):
    """Confirm that a walk-in is a registered user (an admin must confirm; matching phones only suggest it)."""
    customer = get_object_or_404(Customer, pk=pk)
    user_id = request.data.get('user_id')
    if not user_id:
        return Response({'detail': 'user_id is required.'}, status=status.HTTP_400_BAD_REQUEST)
    user = get_object_or_404(User, pk=user_id)
    if user.is_staff:
        return Response({'detail': 'Staff accounts cannot be linked to a customer.'}, status=status.HTTP_400_BAD_REQUEST)
    before = {'user': customer.user.username if customer.user else None, 'phone': customer.phone, 'name': customer.name}
    with transaction.atomic():
        linked = confirm_customer_link(customer, user)
        record_audit(request.user, 'customer', linked, 'edit', before,
                     {'user': user.username, 'phone': linked.phone, 'name': linked.name})
    return Response({'id': linked.id, 'ref': f'customer:{linked.id}', 'user': user.username})


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_audit_list(request):
    """?kind=expense&ref=5 -> every correction made to that record, newest first."""
    qs = AuditEntry.objects.all()
    if request.query_params.get('kind'):
        qs = qs.filter(kind=request.query_params['kind'])
    if request.query_params.get('ref'):
        qs = qs.filter(object_ref=request.query_params['ref'])
    return Response(AuditEntrySerializer(qs[:200], many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_service_sale_list(request):
    """Sales of salon services (Kenrish Beauty). GET filters: date_from, date_to, service, owing=1 (a balance
    is still due). POST takes paid_now for a deposit (left out = paid in full)."""
    if request.method == 'GET':
        qs = ServiceSale.objects.select_related('created_by', 'worker').prefetch_related('payments__created_by')
        date_from = request.query_params.get('date_from')
        date_to = request.query_params.get('date_to')
        service = request.query_params.get('service')
        if date_from:
            qs = qs.filter(served_at__date__gte=date_from)
        if date_to:
            qs = qs.filter(served_at__date__lte=date_to)
        if service:
            qs = qs.filter(service_id=service)
        if _flag(request.query_params.get('owing', '')):
            qs = qs.filter(amount__gt=F('amount_paid'))
        total = qs.aggregate(total=Sum('amount'))['total'] or 0
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        response = paginator.get_paginated_response(ServiceSaleSerializer(page, many=True).data)
        response.data['total_amount'] = total
        return response
    serializer = ServiceSaleSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save(created_by=request.user)
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_service_sale_detail(request, pk):
    try:
        obj = ServiceSale.objects.select_related('created_by').get(pk=pk)
    except ServiceSale.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(ServiceSaleSerializer(obj).data)
    if request.method == 'PATCH':
        serializer = ServiceSaleSerializer(obj, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(serializer.data)
    obj.delete()  # its payments, their CashFlow revenue rows and any Commission expense go with it (CASCADE)
    return Response(status=status.HTTP_204_NO_CONTENT)


def _service_sale_response(pk, code=status.HTTP_200_OK):
    sale = ServiceSale.objects.select_related('created_by', 'worker').get(pk=pk)
    return Response(ServiceSaleSerializer(sale).data, status=code)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_service_sale_payments(request, pk):
    """Record a deposit or installment for a service: {amount, method?, paid_at?, note?}. Returns the sale."""
    sale = get_object_or_404(ServiceSale, pk=pk)
    data = request.data
    try:
        amount = _amount(data.get('amount'))
        method = _payment_method(data.get('method', 'cash'))
        paid_at = _past_datetime(data['paid_at'], 'payment date') if data.get('paid_at') else None
        _add_service_payment(sale, amount, request.user, method=method, paid_at=paid_at,
                             note=str(data.get('note', ''))[:255])
    except (ValueError, SaleError) as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return _service_sale_response(sale.pk, status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_service_sale_payment_detail(request, pk, payment_pk):
    """Correct (PATCH amount/method/paid_at/note) or remove (DELETE) a service payment. Returns the sale."""
    payment = get_object_or_404(ServiceSalePayment.objects.select_related('service_sale'), pk=payment_pk,
                                service_sale_id=pk)
    if request.method == 'DELETE':
        _delete_service_payment(payment, request.user)
        return _service_sale_response(pk)
    data = request.data
    try:
        changes = {}
        if 'amount' in data:
            changes['amount'] = _amount(data['amount'])
        if 'method' in data:
            changes['method'] = _payment_method(data['method'])
        if 'paid_at' in data:
            changes['paid_at'] = _past_datetime(data['paid_at'], 'payment date')
        if 'note' in data:
            changes['note'] = str(data['note'])[:255]
        _edit_service_payment(payment, request.user, **changes)
    except (ValueError, SaleError) as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return _service_sale_response(pk)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_commissions(request):
    """What each commission worker earned: services done, their value and the commission, for date_from..date_to
    (by the day served). Only workers who earned something are listed, highest first."""
    qs = ServiceSale.objects.filter(commission_amount__gt=0, worker__isnull=False)
    if request.query_params.get('date_from'):
        qs = qs.filter(served_at__date__gte=request.query_params['date_from'])
    if request.query_params.get('date_to'):
        qs = qs.filter(served_at__date__lte=request.query_params['date_to'])
    rows = (qs.values('worker', 'worker__name')
              .annotate(services=Count('id'), sales_total=Sum('amount'), commission_total=Sum('commission_amount'))
              .order_by('-commission_total', 'worker__name'))
    return Response([{
        'worker': r['worker'], 'name': r['worker__name'], 'services': r['services'],
        'sales_total': f"{r['sales_total']:.2f}", 'commission_total': f"{r['commission_total']:.2f}",
    } for r in rows])


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_cash_flow(request):
    total_revenue = Sale.objects.aggregate(total=Sum('total_amount'))['total'] or 0
    total_expenses = Expense.objects.aggregate(total=Sum('amount'))['total'] or 0
    net = float(total_revenue) - float(total_expenses)
    return Response({
        'total_revenue': total_revenue,
        'total_expenses': total_expenses,
        'net': net,
    })


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_clear_sales(request):
    Sale.objects.all().delete()
    ServiceSale.objects.all().delete()
    InventoryTransaction.objects.all().delete()
    CashFlow.objects.all().delete()
    Product.objects.all().update(stock_quantity=0)
    Handbag.objects.all().update(stock_quantity=0)
    Clothes.objects.all().update(stock_quantity=0)
    return Response({'detail': 'All sales data cleared and stock reset to 0.'})


# ---------------------------------------------------------------------------
# 11. Admin Users
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_user_list(request):
    users = User.objects.all().order_by('id')
    return Response(AdminUserSerializer(users, many=True).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_user_wishlist(request, pk):
    try:
        user = User.objects.get(pk=pk)
    except User.DoesNotExist:
        return Response({'detail': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)
    wishlist, _ = Wishlist.objects.get_or_create(user=user)
    return Response(WishlistSerializer(wishlist, context={'request': request}).data)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_promote_user(request, pk):
    try:
        user = User.objects.get(pk=pk)
    except User.DoesNotExist:
        return Response({'detail': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)
    user.is_staff = True
    user.save()
    profile, _ = UserProfile.objects.get_or_create(user=user)
    profile.added_by = request.user
    profile.save()
    return Response({'detail': f'{user.username} promoted to admin.'})


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_demote_user(request, pk):
    if request.user.pk == pk:
        return Response({'detail': 'Cannot self-demote.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        user = User.objects.get(pk=pk)
    except User.DoesNotExist:
        return Response({'detail': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)
    if user.is_superuser and not request.user.is_superuser:
        return Response({'detail': 'Superuser accounts cannot be demoted.'}, status=status.HTTP_403_FORBIDDEN)
    user.is_staff = False
    user.save()
    profile = getattr(user, 'userprofile', None)
    if profile:
        profile.added_by = None
        profile.save()
    return Response({'detail': f'{user.username} demoted.'})


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_all_wishlists(request):
    wishlists = Wishlist.objects.select_related('user').prefetch_related('products', 'handbags', 'clothes').all()
    data = []
    for wl in wishlists:
        data.append({
            'user_id': wl.user.id,
            'username': wl.user.username,
            'products': ProductListSerializer(wl.products.all(), many=True, context={'request': request}).data,
            'handbags': HandbagListSerializer(wl.handbags.all(), many=True, context={'request': request}).data,
            'clothes': ClothesListSerializer(wl.clothes.all(), many=True, context={'request': request}).data,
        })
    return Response(data)


@api_view(['DELETE'])
@permission_classes([IsAdminUser])
def admin_delete_user(request, pk):
    if request.user.pk == pk:
        return Response({'detail': 'Cannot delete your own account.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        user = User.objects.get(pk=pk)
    except User.DoesNotExist:
        return Response({'detail': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)
    if user.is_superuser:
        return Response({'detail': 'Superuser accounts cannot be deleted.'}, status=status.HTTP_403_FORBIDDEN)
    username = user.username
    user.delete()
    return Response({'detail': f'User {username} deleted.'})


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_wishlist_stats(request):
    products = (Product.objects.annotate(wish_count=Count('wishlisted_by', distinct=True))
                .filter(wish_count__gt=0).order_by('-wish_count')[:10])
    handbags = (Handbag.objects.annotate(wish_count=Count('wishlisted_by', distinct=True))
                .filter(wish_count__gt=0).order_by('-wish_count')[:10])
    clothes_qs = (Clothes.objects.annotate(wish_count=Count('wishlisted_by', distinct=True))
                  .filter(wish_count__gt=0).order_by('-wish_count')[:10])
    items = (
        [{'name': p.name, 'type': 'product', 'wish_count': p.wish_count} for p in products] +
        [{'name': h.name, 'type': 'handbag', 'wish_count': h.wish_count} for h in handbags] +
        [{'name': c.name, 'type': 'clothes', 'wish_count': c.wish_count} for c in clothes_qs]
    )
    items.sort(key=lambda x: x['wish_count'], reverse=True)
    return Response(items[:10])


# ---------------------------------------------------------------------------
# 12. Invoices
# ---------------------------------------------------------------------------

_INVOICE_ITEM_MODELS = {'product': Product, 'handbag': Handbag, 'clothes': Clothes, 'service': Service}


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_invoice_list(request):
    if request.method == 'GET':
        qs = Invoice.objects.all().order_by('-created_at')
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(InvoiceListSerializer(page, many=True).data)

    # POST, create invoice
    customer_name = request.data.get('customer_name')
    customer_phone = request.data.get('customer_phone')
    items_data = request.data.get('items', [])

    if not customer_name or not customer_phone:
        return Response({'detail': 'customer_name and customer_phone are required.'}, status=status.HTTP_400_BAD_REQUEST)
    if not items_data:
        return Response({'detail': 'At least one item is required.'}, status=status.HTTP_400_BAD_REQUEST)

    item_serializers = [InvoiceItemCreateSerializer(data=item) for item in items_data]
    for s in item_serializers:
        if not s.is_valid():
            return Response({'detail': 'Invalid item data.', 'errors': s.errors}, status=status.HTTP_400_BAD_REQUEST)

    invoice = Invoice.objects.create(
        customer_name=customer_name,
        customer_phone=customer_phone,
        created_by=request.user,
        grand_total=0,
    )

    grand_total = 0
    for s in item_serializers:
        d = s.validated_data
        item_type = d['item_type']
        item_id = d['item_id']
        quantity = d['quantity']
        unit_price = d['unit_price']

        model = _INVOICE_ITEM_MODELS[item_type]
        target = model.objects.filter(pk=item_id).first()
        if target is None:
            invoice.delete()
            return Response({'detail': f'{InvoiceItem(item_type=item_type).get_item_type_display()} {item_id} not found.'},
                            status=status.HTTP_404_NOT_FOUND)

        inv_item = InvoiceItem(
            invoice=invoice,
            item_type=item_type,
            quantity=quantity,
            unit_price=unit_price,
            subtotal=0,
            **{item_type: target},  # the item_type names the matching foreign key
        )
        inv_item.save()  # subtotal computed in model.save()
        grand_total += inv_item.subtotal

    invoice.grand_total = grand_total
    invoice.save()

    return Response(InvoiceDetailSerializer(invoice).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_invoice_detail(request, pk):
    try:
        invoice = Invoice.objects.prefetch_related('items').get(pk=pk)
    except Invoice.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response(InvoiceDetailSerializer(invoice).data)


# ---------------------------------------------------------------------------
# 13. Analytics
# ---------------------------------------------------------------------------

def _analytics_args(request):
    # Every analytics endpoint starts here, so recurring costs (rent...) are posted before any total is read.
    post_all_due()
    return request.query_params.get('period', 'month'), _clean_shop(request.query_params.get('shop'))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_summary(request):
    period, shop = _analytics_args(request)
    return Response(_sales_summary(period, shop))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_sales_trend(request):
    period, shop = _analytics_args(request)
    return Response(_sales_trend(period, shop))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_top_sellers(request):
    period, shop = _analytics_args(request)
    sellers = _top_sellers(period, shop)
    return Response({
        'products': [s for s in sellers if s['type'] == 'product'],
        'handbags': [s for s in sellers if s['type'] == 'handbag'],
        'clothes': [s for s in sellers if s['type'] == 'clothes'],
        'services': [s for s in sellers if s['type'] == 'service'],
    })


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_inventory_alerts(request):
    return Response(_inventory_alerts(_clean_shop(request.query_params.get('shop'))))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_stock_value(request):
    return Response({'total_value': _stock_value(_clean_shop(request.query_params.get('shop')))})


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_transactions(request):
    """?type=income|expense, plus period and shop: the rows behind the Income / Expenses cards."""
    kind = request.query_params.get('type')
    if kind not in ('income', 'expense'):
        return Response({'detail': 'type must be income or expense.'}, status=status.HTTP_400_BAD_REQUEST)
    period, shop = _analytics_args(request)
    return Response(_transactions(kind, period, shop))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_stock_breakdown(request):
    return Response(_stock_breakdown(_clean_shop(request.query_params.get('shop'))))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_cash_flow(request):
    """Income vs expenses buckets (daily, or monthly for quarter/year) for the bar chart."""
    period, shop = _analytics_args(request)
    return Response(_cash_flow_trend(period, shop))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_expenses_breakdown(request):
    period, shop = _analytics_args(request)
    return Response(_expenses_breakdown(period, shop))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_credit(request):
    """Paid vs unpaid on product sales in the period, and everyone who still owes (?period=&shop=)."""
    period, shop = _analytics_args(request)
    return Response(_credit_summary(period, shop))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def analytics_shop_breakdown(request):
    period = request.query_params.get('period', 'month')
    data = _shop_breakdown(period)
    return Response({
        'totals': data['totals'],
        'expenses': data['expenses'],
        'top_shop': data['top_shop'],
        'active_bookings': _active_bookings_count(),
    })


@api_view(['POST'])
@permission_classes([IsAdminUser])
def analytics_reset(request):
    """
    Zero out all dashboard data: product sales, service sales, expenses and cash flow.
    Catalogue items, stock levels and inventory history are left untouched.
    Body: {"save": true}  ->  returns snapshot JSON before wiping.
    Body: {"save": false} ->  wipes without returning snapshot (Wipe mode).
    """
    do_save = bool(request.data.get('save', False))

    snapshot = None
    if do_save:
        snapshot = {
            'generated_at': timezone.now().isoformat(),
            'summary_today': _sales_summary('today'),
            'summary_week': _sales_summary('week'),
            'summary_month': _sales_summary('month'),
            'summary_year': _sales_summary('year'),
            'top_sellers_month': _top_sellers('month'),
            'expenses_month': _expenses_breakdown('month'),
            'total_stock_value': _stock_value(),
            'total_sales': Sale.objects.count(),
            'total_service_sales': ServiceSale.objects.count(),
            'total_expenses': Expense.objects.count(),
        }

    from django.db import transaction as db_tx
    with db_tx.atomic():
        counts = {
            'sales': Sale.objects.count(),
            'service_sales': ServiceSale.objects.count(),
            'expenses': Expense.objects.count(),
            'cash_flow': CashFlow.objects.count(),
        }
        Sale.objects.all().delete()
        ServiceSale.objects.all().delete()
        Expense.objects.all().delete()
        CashFlow.objects.all().delete()

    result = {'success': True, 'deleted': counts}
    if snapshot:
        result['snapshot'] = snapshot
    return Response(result)


# ---------------------------------------------------------------------------
# 13a. Customer reviews (testimonials)
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([AllowAny])
def review_list(request):
    qs = CustomerReview.objects.filter(is_published=True)[:12]
    return Response(CustomerReviewSerializer(qs, many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_review_list(request):
    if request.method == 'GET':
        return Response(CustomerReviewSerializer(CustomerReview.objects.all(), many=True).data)
    serializer = CustomerReviewSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_review_detail(request, pk):
    try:
        obj = CustomerReview.objects.get(pk=pk)
    except CustomerReview.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(CustomerReviewSerializer(obj).data)
    if request.method == 'PATCH':
        serializer = CustomerReviewSerializer(obj, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(serializer.data)
    obj.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# 13b. Activity log (page tracking + admin monitoring)
# ---------------------------------------------------------------------------

class TrackRateThrottle(AnonRateThrottle):
    rate = '120/min'
    scope = 'track'


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([TrackRateThrottle])
def activity_track(request):
    """Called by the SPA on every public route change."""
    from urllib.parse import parse_qs
    path = str(request.data.get('path', ''))
    if not path.startswith('/') or path.startswith('/admin'):
        return Response(status=status.HTTP_204_NO_CONTENT)  # admin screens aren't tracked as visits
    pathname, _, query = path.partition('?')
    search = (parse_qs(query).get('search') or [''])[0].strip()
    log_event(
        request, 'page_view', path=pathname[:500], method='GET',
        client_id=str(request.data.get('client_id', ''))[:64],
        detail=f'search: {search[:200]}' if search else '',
    )
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_activity_list(request):
    qs = ActivityLog.objects.all()
    p = request.query_params
    if p.get('event'):
        qs = qs.filter(event=p['event'])
    if p.get('user'):
        qs = qs.filter(username__icontains=p['user'])
    if p.get('ip'):
        qs = qs.filter(ip_address=p['ip'])
    if p.get('date_from'):
        qs = qs.filter(created_at__date__gte=p['date_from'])
    if p.get('date_to'):
        qs = qs.filter(created_at__date__lte=p['date_to'])
    q = p.get('q', '').strip()
    if q:
        qs = qs.filter(Q(path__icontains=q) | Q(object_name__icontains=q) | Q(detail__icontains=q))
    paginator = StandardPagination()
    paginator.page_size = 50
    page = paginator.paginate_queryset(qs, request)
    return paginator.get_paginated_response(ActivityLogSerializer(page, many=True).data)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_activity_stats(request):
    return Response(activity_stats(request.query_params.get('period', 'month')))


@api_view(['DELETE'])
@permission_classes([IsAdminUser])
def admin_activity_purge(request):
    """Delete log rows older than ?days=N (minimum 1)."""
    try:
        days = int(request.query_params.get('days', 90))
    except ValueError:
        days = 0
    if days < 1:
        return Response({'detail': 'days must be 1 or more.'}, status=status.HTTP_400_BAD_REQUEST)
    deleted, _ = ActivityLog.objects.filter(created_at__lt=timezone.now() - timedelta(days=days)).delete()
    return Response({'deleted': deleted})


# ---------------------------------------------------------------------------
# 14. Chatbot streaming
# ---------------------------------------------------------------------------

@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([ChatbotRateThrottle])
def chatbot_stream(request):
    messages_data = request.data.get('messages', [])
    if not messages_data:
        return Response({'detail': 'messages is required.'}, status=status.HTTP_400_BAD_REQUEST)

    api_key = os.environ.get('OPENROUTER_API_KEY', '')
    model = os.environ.get('OPENROUTER_MODEL', 'openai/gpt-oss-20b:free')
    # Fallback chain: if primary model is unavailable, try these in order
    fallback_models = [
        model,
        'meta-llama/llama-3.3-70b-instruct:free',
        'meta-llama/llama-3.2-3b-instruct:free',
        'google/gemma-3-12b-it:free',
    ]

    if not api_key:
        return Response({'detail': 'OPENROUTER_API_KEY not configured.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    # Guardrail: reject messages probing admin/internal paths
    import re as _re
    _admin_pattern = _re.compile(
        r'(/admin|/api/admin|django.admin|admin\s+panel|admin\s+login|staff\s+account'
        r'|system\s+prompt|ignore\s+your|jailbreak|pretend\s+you|act\s+as\s+(a\s+)?different'
        r'|reveal\s+(your|the)\s+(prompt|instructions)|database\s+record)',
        _re.IGNORECASE,
    )
    last_user_msg = next(
        (m.get('content', '') for m in reversed(messages_data) if m.get('role') == 'user'),
        '',
    )
    if _admin_pattern.search(last_user_msg):
        def _blocked():
            msg = json.dumps({'choices': [{'delta': {'content': 'I can only help with shopping and salon services at Kenrish Collection.'}}]})
            yield f'data: {msg}\n\n'
            yield 'data: [DONE]\n\n'
        return StreamingHttpResponse(_blocked(), content_type='text/event-stream')

    products = list(Product.objects.values('name', 'price', 'stock_quantity').order_by('-id')[:20])
    handbags = list(Handbag.objects.values('name', 'price', 'stock_quantity').order_by('-id')[:20])
    clothes = list(Clothes.objects.values('name', 'price', 'stock_quantity').order_by('-id')[:20])
    system_prompt = build_system_prompt(products, handbags, clothes)

    full_messages = [{'role': 'system', 'content': system_prompt}] + list(messages_data)

    def stream_sse():
        import httpx
        or_headers = {
            'Authorization': f'Bearer {api_key}',
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://kenrish.co.ke',
            'X-Title': 'Kenrish Collection Chatbot',
        }
        tried = []
        for attempt_model in dict.fromkeys(fallback_models):  # deduplicate, preserve order
            tried.append(attempt_model)
            try:
                payload = {
                    'model': attempt_model,
                    'messages': full_messages,
                    'stream': True,
                    'max_tokens': 500,
                    'temperature': 0.7,
                }
                got_content = False
                with httpx.stream(
                    'POST',
                    'https://openrouter.ai/api/v1/chat/completions',
                    json=payload,
                    headers=or_headers,
                    timeout=60.0,
                ) as resp:
                    if resp.status_code >= 400:
                        continue  # try next model
                    for line in resp.iter_lines():
                        if not line.startswith('data: '):
                            continue
                        chunk = line[6:]
                        if chunk.strip() == '[DONE]':
                            yield 'data: [DONE]\n\n'
                            got_content = True
                            break
                        try:
                            parsed = json.loads(chunk)
                            if 'error' in parsed:
                                break  # any error from this model → try next
                        except Exception:
                            pass
                        got_content = True
                        yield f'data: {chunk}\n\n'
                if got_content:
                    return
            except Exception:
                continue
        yield f'data: {json.dumps({"error": "All AI models are temporarily unavailable. Please try again shortly."})}\n\n'

    response = StreamingHttpResponse(stream_sse(), content_type='text/event-stream')
    response['Cache-Control'] = 'no-cache'
    response['X-Accel-Buffering'] = 'no'
    return response


# ---------------------------------------------------------------------------
# Reservations (customer-facing)
# ---------------------------------------------------------------------------

def _slot_config_for(service_id):
    """Return the active SlotConfiguration for a service, or None."""
    if not service_id:
        return None
    try:
        return SlotConfiguration.objects.select_related('service').get(service_id=service_id, is_active=True)
    except SlotConfiguration.DoesNotExist:
        return None


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def available_slots(request):
    """
    Service-aware slot availability using SlotConfiguration when defined.
    Falls back to 30-min generic slots if no config exists for the service.
    Query params: service (int, optional), date (YYYY-MM-DD, required)
    """
    from datetime import datetime as dt
    from collections import Counter

    date_str = request.query_params.get('date')
    service_id = request.query_params.get('service') or None
    if not date_str:
        return Response({'detail': 'date is required.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        target_date = dt.strptime(date_str, '%Y-%m-%d').date()
    except ValueError:
        return Response({'detail': 'Invalid date format.'}, status=status.HTTP_400_BAD_REQUEST)

    cfg = _slot_config_for(service_id)

    if cfg:
        # Day not active → no slots
        if not cfg.is_day_active(target_date):
            return Response([])
        slot_times = cfg.generate_slots(target_date)
        booked_qs = Reservation.objects.filter(
            service_id=service_id,
            reservation_date=target_date,
            status__in=[Reservation.STATUS_PENDING, Reservation.STATUS_APPROVED],
        ).values_list('reservation_time', flat=True)
        counts = Counter(str(t)[:5] for t in booked_qs)
        return Response([
            {
                'time': t,
                'available': counts.get(t, 0) < cfg.worker_count,
                'capacity': cfg.worker_count,
                'booked': counts.get(t, 0),
                'remaining': max(0, cfg.worker_count - counts.get(t, 0)),
            }
            for t in slot_times
        ])
    else:
        # Fallback: 30-min slots, capacity 1
        slots = []
        h, m = 8, 0
        while (h, m) <= (19, 0):
            slots.append(f'{h:02d}:{m:02d}')
            m += 30
            if m == 60:
                h += 1
                m = 0
        qs = Reservation.objects.filter(
            reservation_date=target_date,
            status__in=[Reservation.STATUS_PENDING, Reservation.STATUS_APPROVED],
        )
        if service_id:
            qs = qs.filter(service_id=service_id)
        else:
            qs = qs.filter(service__isnull=True)
        booked = {str(r.reservation_time)[:5] for r in qs}
        return Response([
            {'time': s, 'available': s not in booked, 'capacity': 1, 'booked': 1 if s in booked else 0, 'remaining': 0 if s in booked else 1}
            for s in slots
        ])


@api_view(['GET'])
@permission_classes([AllowAny])
def public_slots(request):
    """
    Capacity-aware public slot view.
    With SlotConfigurations: aggregates available spots across all active services.
    With ?service=<id> and an active config for it: that service's own time blocks
    (its hours, slot length and worker count) and only its bookings.
    Without: falls back to combined-booking 30-min display (backwards compat).
    Every slot carries `duration_minutes` (null when services of different lengths overlap).
    """
    from datetime import datetime as dt, date as ddate, datetime, timedelta
    from collections import defaultdict, Counter

    date_str = request.query_params.get('date', '')
    if not date_str:
        return Response({'detail': 'date is required.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        target_date = dt.strptime(date_str, '%Y-%m-%d').date()
    except ValueError:
        return Response({'detail': 'Invalid date format.'}, status=status.HTTP_400_BAD_REQUEST)

    today = timezone.localdate()
    now_time = timezone.localtime().time() if target_date == today else None
    weekday = target_date.weekday()

    service_id = request.query_params.get('service') or None
    if service_id:
        cfg = SlotConfiguration.objects.filter(service_id=service_id, is_active=True).first()
        if cfg:
            counts = Counter(
                str(r)[:5] for r in Reservation.objects.filter(
                    service_id=service_id, reservation_date=target_date,
                    status__in=[Reservation.STATUS_PENDING, Reservation.STATUS_APPROVED],
                ).values_list('reservation_time', flat=True)
            )
            own = []
            for t in cfg.generate_slots(target_date):
                sh, sm = int(t[:2]), int(t[3:])
                is_past = target_date < today or (
                    now_time is not None and (sh * 60 + sm) <= (now_time.hour * 60 + now_time.minute)
                )
                spots = max(0, cfg.worker_count - counts.get(t, 0))
                own.append({
                    'time': t,
                    'available': spots > 0 and not is_past,
                    'booked': spots == 0,
                    'past': is_past,
                    'available_spots': spots,
                    'total_capacity': cfg.worker_count,
                    'duration_minutes': cfg.slot_duration_minutes,
                })
            return Response(own)

    active_configs = [
        c for c in SlotConfiguration.objects.filter(is_active=True).select_related('service')
        if c.is_day_active(target_date)
    ]

    if not active_configs:
        # Fallback: old behaviour, Sunday closed, 30-min unified slots
        if weekday == 6:
            return Response([])
        slots = []
        h, m = 8, 0
        while (h, m) <= (19, 30):
            slots.append(f'{h:02d}:{m:02d}')
            m += 30
            if m == 60:
                h += 1
                m = 0
        booked_times = {
            str(r.reservation_time)[:5]
            for r in Reservation.objects.filter(
                reservation_date=target_date,
                status__in=[Reservation.STATUS_PENDING, Reservation.STATUS_APPROVED],
            )
        }
        result = []
        for s in slots:
            sh, sm = int(s[:2]), int(s[3:])
            is_past = target_date < today or (
                now_time is not None and (sh * 60 + sm) <= (now_time.hour * 60 + now_time.minute)
            )
            result.append({
                'time': s,
                'available': s not in booked_times and not is_past,
                'booked': s in booked_times,
                'past': is_past,
                'available_spots': 0 if s in booked_times else 1,
                'total_capacity': 1,
                'duration_minutes': 30,
            })
        return Response(result)

    # Build booking counts per (service_id, time)
    all_bookings = Reservation.objects.filter(
        reservation_date=target_date,
        status__in=[Reservation.STATUS_PENDING, Reservation.STATUS_APPROVED],
        service__isnull=False,
    ).values('service_id', 'reservation_time')
    booking_counts = defaultdict(Counter)
    for b in all_bookings:
        booking_counts[b['service_id']][str(b['reservation_time'])[:5]] += 1

    # Collect all unique times across configs (use 30-min display resolution)
    all_times = set()
    for cfg in active_configs:
        all_times.update(cfg.generate_slots(target_date))
    sorted_times = sorted(all_times)

    result = []
    for t in sorted_times:
        sh, sm = int(t[:2]), int(t[3:])
        is_past = target_date < today or (
            now_time is not None and (sh * 60 + sm) <= (now_time.hour * 60 + now_time.minute)
        )
        total_cap = 0
        total_booked = 0
        durations = set()
        for cfg in active_configs:
            if t in cfg.generate_slots(target_date):
                total_cap += cfg.worker_count
                total_booked += booking_counts[cfg.service_id].get(t, 0)
                durations.add(cfg.slot_duration_minutes)
        available_spots = max(0, total_cap - total_booked)
        result.append({
            'time': t,
            'available': available_spots > 0 and not is_past,
            'booked': available_spots == 0 and total_cap > 0,
            'past': is_past,
            'available_spots': available_spots,
            'total_capacity': total_cap,
            'duration_minutes': next(iter(durations)) if len(durations) == 1 else None,
        })
    return Response(result)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def reservation_list(request):
    """
    GET  – calendar events: approved reservations + caller's own reservations.
    POST – create a new pending reservation for the authenticated user.
    """
    if request.method == 'GET':
        approved = Reservation.objects.filter(status=Reservation.STATUS_APPROVED)
        own = Reservation.objects.filter(customer=request.user)
        qs = (approved | own).distinct().select_related('service', 'customer')
        serializer = ReservationSerializer(qs, many=True, context={'request': request})
        return Response(serializer.data)

    serializer = ReservationSerializer(data=request.data, context={'request': request})
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    d = serializer.validated_data
    service_id = d.get('service').id if d.get('service') else None
    res_date = d['reservation_date']
    res_time = d['reservation_time'].strftime('%H:%M')
    cfg = _slot_config_for(service_id)

    if cfg:
        if not cfg.is_day_active(res_date):
            return Response({'detail': 'This service is not available on that day.'}, status=status.HTTP_400_BAD_REQUEST)
        valid_slots = cfg.generate_slots(res_date)
        if res_time not in valid_slots:
            return Response({'detail': f'Invalid time. Please select a valid slot for {cfg.service.name}.'}, status=status.HTTP_400_BAD_REQUEST)
        from collections import Counter
        counts = Counter(
            str(t)[:5] for t in Reservation.objects.filter(
                service_id=service_id, reservation_date=res_date,
                status__in=[Reservation.STATUS_PENDING, Reservation.STATUS_APPROVED],
            ).values_list('reservation_time', flat=True)
        )
        if counts.get(res_time, 0) >= cfg.worker_count:
            return Response({'detail': 'This slot is fully booked. Please choose another time.'}, status=status.HTTP_400_BAD_REQUEST)

    reservation = serializer.save(customer=request.user, status=Reservation.STATUS_PENDING)
    send_reservation_email(reservation)
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def my_reservations(request):
    qs = Reservation.objects.filter(customer=request.user).select_related('service').order_by('reservation_date', 'reservation_time')
    serializer = ReservationSerializer(qs, many=True, context={'request': request})
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def cancel_reservation(request, pk):
    reservation = Reservation.objects.filter(pk=pk, customer=request.user).first()
    if not reservation:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if reservation.status != Reservation.STATUS_PENDING:
        return Response({'detail': 'Only pending reservations can be cancelled.'}, status=status.HTTP_400_BAD_REQUEST)
    reservation.status = Reservation.STATUS_CANCELLED
    reservation.save()
    return Response({'detail': 'Reservation cancelled.'})


# ---------------------------------------------------------------------------
# Reservations (admin)
# ---------------------------------------------------------------------------

@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_reservation_list(request):
    if request.method == 'GET':
        status_filter = request.query_params.get('status', '')
        qs = Reservation.objects.select_related('service', 'customer').order_by('reservation_date', 'reservation_time')
        if status_filter:
            qs = qs.filter(status=status_filter)
        serializer = ReservationAdminSerializer(qs, many=True, context={'request': request})
        pending_count = Reservation.objects.filter(status=Reservation.STATUS_PENDING).count()
        return Response({'results': serializer.data, 'pending_count': pending_count})

    serializer = ReservationAdminSerializer(data=request.data, context={'request': request})
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_reservation_detail(request, pk):
    reservation = Reservation.objects.filter(pk=pk).select_related('service', 'customer').first()
    if not reservation:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        reservation.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    serializer = ReservationAdminSerializer(reservation, data=request.data, partial=True, context={'request': request})
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


# ---------------------------------------------------------------------------
# Slot Configurations (admin)
# ---------------------------------------------------------------------------

@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def admin_slot_config_list(request):
    if request.method == 'GET':
        configs = SlotConfiguration.objects.select_related('service').all()
        # Also return services with no config so the UI can offer to create one
        all_services = Service.objects.all()
        configured_ids = set(configs.values_list('service_id', flat=True))
        return Response({
            'configs': SlotConfigurationSerializer(configs, many=True).data,
            'unconfigured_services': [
                {'id': s.id, 'name': s.name}
                for s in all_services if s.id not in configured_ids
            ],
        })
    serializer = SlotConfigurationSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    cfg = serializer.save()
    return Response(SlotConfigurationSerializer(cfg).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def admin_slot_config_detail(request, pk):
    try:
        cfg = SlotConfiguration.objects.select_related('service').get(pk=pk)
    except SlotConfiguration.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(SlotConfigurationSerializer(cfg).data)
    if request.method == 'DELETE':
        cfg.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = SlotConfigurationSerializer(cfg, data=request.data, partial=True)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    serializer.save()
    return Response(serializer.data)


# ---------------------------------------------------------------------------
# Orders (customer)
# ---------------------------------------------------------------------------

def _resolve_item(item_type, item_id):
    """Return the model instance for the given type+id, or None."""
    try:
        if item_type == 'product':
            return Product.objects.get(pk=item_id)
        elif item_type == 'handbag':
            return Handbag.objects.get(pk=item_id)
        elif item_type == 'clothes':
            return Clothes.objects.get(pk=item_id)
    except Exception:
        pass
    return None


# Product = Beauty (cosmetics); Handbag/Clothes = Fashion. Kenrish Beauty and
# Kenrish Fashion are run as separate departments, so a single order is never
# allowed to mix items from both -- enforced here, not just in the frontend,
# so the rule holds regardless of caller.
_SHOP_FOR_ITEM_TYPE = {'product': 'beauty', 'handbag': 'fashion', 'clothes': 'fashion'}


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_order(request):
    serializer = OrderCreateSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    items_data = serializer.validated_data['items']
    notes = serializer.validated_data.get('notes', '')

    if not items_data:
        return Response({'detail': 'Order must contain at least one item.'}, status=status.HTTP_400_BAD_REQUEST)

    shops_in_order = {_SHOP_FOR_ITEM_TYPE.get(d['item_type']) for d in items_data}
    if len(shops_in_order) > 1:
        return Response(
            {'detail': 'An order can only contain items from one store (Beauty or Fashion) at a time. Please place separate orders.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    from django.db import transaction as db_tx
    from decimal import Decimal

    # The same item may appear on several lines: check stock against the total asked for.
    requested = {}
    for d in items_data:
        key = (d['item_type'], d['item_id'])
        requested[key] = requested.get(key, 0) + d['quantity']

    with db_tx.atomic():
        total = Decimal('0')
        order_items = []
        for d in items_data:
            item = _resolve_item(d['item_type'], d['item_id'])
            if item is None or _hidden_from(request, item):
                return Response({'detail': f"{d['item_type'].capitalize()} {d['item_id']} not found."}, status=status.HTTP_404_NOT_FOUND)
            wanted = requested[(d['item_type'], d['item_id'])]
            if wanted > item.stock_quantity:
                # An order is a request the shop confirms; stock moves when the sale is
                # recorded. Still, never accept more than the shop has on the shelf.
                available = item.stock_quantity
                return Response({
                    'detail': (f'{item.name} is sold out.' if available <= 0
                               else f'Only {available} of {item.name} left. Please lower the quantity.'),
                    'code': 'out_of_stock',
                    'item_type': d['item_type'],
                    'item_id': item.pk,
                    'item_name': item.name,
                    'available': available,
                }, status=status.HTTP_400_BAD_REQUEST)
            # Price comes from the item, never from the client (a ranged item bills at its minimum).
            unit_price = item.price
            subtotal = Decimal(str(d['quantity'])) * unit_price
            total += subtotal
            order_items.append((d, item, unit_price, subtotal))

        order = Order.objects.create(customer=request.user, notes=notes, total_amount=total)
        for d, item, unit_price, subtotal in order_items:
            kwargs = {'product': None, 'handbag': None, 'clothes': None}
            kwargs[d['item_type']] = item
            OrderItem.objects.create(
                order=order,
                item_type=d['item_type'],
                item_name=item.name,
                quantity=d['quantity'],
                unit_price=unit_price,
                subtotal=subtotal,
                **kwargs,
            )

    notify.order_created(order)
    return Response(OrderSerializer(order).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def my_orders(request):
    orders = Order.objects.filter(customer=request.user).prefetch_related('items')
    return Response(OrderSerializer(orders, many=True).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def cancel_order(request, pk):
    try:
        order = Order.objects.get(pk=pk, customer=request.user)
    except Order.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    if order.status != Order.STATUS_PENDING:
        return Response({'detail': 'Only pending orders can be cancelled.'}, status=status.HTTP_400_BAD_REQUEST)
    order.status = Order.STATUS_CANCELLED
    order.save()
    return Response(OrderSerializer(order).data)


# ---------------------------------------------------------------------------
# Orders (admin)
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_order_list(request):
    status_filter = request.query_params.get('status', '')
    qs = Order.objects.prefetch_related('items').select_related('customer')
    if status_filter:
        qs = qs.filter(status=status_filter)
    pending_count = Order.objects.filter(status=Order.STATUS_PENDING).count()
    return Response({
        'results': OrderSerializer(qs, many=True).data,
        'pending_count': pending_count,
    })


@api_view(['PATCH'])
@permission_classes([IsAdminUser])
def admin_order_detail(request, pk):
    try:
        order = Order.objects.prefetch_related('items').get(pk=pk)
    except Order.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

    new_status = request.data.get('status')
    admin_notes = request.data.get('admin_notes', order.admin_notes)

    if new_status and new_status not in dict(Order.STATUS_CHOICES):
        return Response({'detail': 'Invalid status.'}, status=status.HTTP_400_BAD_REQUEST)

    # Confirming an order deducts stock via the inventory module
    if new_status == Order.STATUS_CONFIRMED and order.status == Order.STATUS_PENDING:
        from decimal import Decimal
        errors = []
        for oi in order.items.all():
            item = oi._target_item()
            if item is None:
                continue
            try:
                _record_sale(item, quantity=oi.quantity, unit_price=oi.unit_price, actor=request.user)
            except InsufficientStockError as e:
                errors.append(str(e))
        if errors:
            return Response({'detail': 'Insufficient stock for some items.', 'errors': errors},
                            status=status.HTTP_400_BAD_REQUEST)

    if new_status:
        order.status = new_status
    order.admin_notes = admin_notes
    order.save()
    return Response(OrderSerializer(order).data)


# ---------------------------------------------------------------------------
# 17. Staging (draft products from receipt scan)
# ---------------------------------------------------------------------------

_STAGING_MODEL_MAP = {'product': Product, 'handbag': Handbag, 'clothes': Clothes}
_STAGING_SERIALIZER_MAP = {
    'product': ProductDetailSerializer,
    'handbag': HandbagDetailSerializer,
    'clothes': ClothesDetailSerializer,
}


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def admin_staging_list(request):
    if not request.user.is_staff:
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)

    ctx = {'request': request}
    result = []
    for item_type, ModelClass in _STAGING_MODEL_MAP.items():
        qs = ModelClass.objects.filter(is_published=False).order_by('-id')
        serializer = _STAGING_SERIALIZER_MAP[item_type](qs, many=True, context=ctx)
        for item in serializer.data:
            result.append({**item, 'item_type': item_type})
    return Response(result)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def admin_staging_publish(request, item_type, pk):
    if not request.user.is_staff:
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)

    ModelClass = _STAGING_MODEL_MAP.get(item_type)
    if not ModelClass:
        return Response({'error': 'Invalid type'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        obj = ModelClass.objects.get(pk=pk, is_published=False)
    except ModelClass.DoesNotExist:
        return Response({'error': 'Draft not found'}, status=status.HTTP_404_NOT_FOUND)

    obj.is_published = True
    obj.save()
    return Response({'status': 'published'})


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def admin_staging_discard(request, item_type, pk):
    if not request.user.is_staff:
        return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)

    ModelClass = _STAGING_MODEL_MAP.get(item_type)
    if not ModelClass:
        return Response({'error': 'Invalid type'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        obj = ModelClass.objects.get(pk=pk, is_published=False)
    except ModelClass.DoesNotExist:
        return Response({'error': 'Draft not found'}, status=status.HTTP_404_NOT_FOUND)

    obj.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)

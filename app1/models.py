from decimal import Decimal, ROUND_HALF_UP

from django.db import models
from django.contrib.auth.models import User
from django.db.models import Avg
from django.core.validators import MinValueValidator, MaxValueValidator
from django.utils import timezone


class Product(models.Model):
    name = models.CharField(max_length=255)
    description = models.TextField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    image = models.ImageField(upload_to="product_images/", null=True, blank=True)
    average_rating = models.FloatField(default=0.0)  # ✅ stored field
    is_featured = models.BooleanField(default=False)
    is_published = models.BooleanField(default=True)

    # Inventory fields
    stock_quantity = models.PositiveIntegerField(default=0)
    cost_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    reorder_level = models.PositiveIntegerField(default=5)
    created_at = models.DateTimeField(auto_now_add=True, null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True, null=True, blank=True)

    def __str__(self):
        return self.name

    def update_average_rating(self):
        """Calculate and update the average rating of the product"""
        avg_rating = self.ratings.aggregate(Avg('value'))['value__avg']
        self.average_rating = avg_rating if avg_rating is not None else 0.0
        self.save()


class ClothesCategory(models.Model):
    """Admin-managed grouping for the Fashion shop's clothes (Men, Women, Kids, ...)."""
    name = models.CharField(max_length=100, unique=True)
    slug = models.SlugField(max_length=120, unique=True, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['sort_order', 'name']
        verbose_name_plural = 'clothes categories'

    def save(self, *args, **kwargs):
        if not self.slug:
            from django.utils.text import slugify
            base = slugify(self.name) or 'category'
            slug, n = base, 2
            while ClothesCategory.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug = f'{base}-{n}'
                n += 1
            self.slug = slug
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


# clothes model (now inventory-enabled)
class Clothes(models.Model):
    # PROTECT: a category that still has clothes can't be deleted out from under them.
    category = models.ForeignKey(
        ClothesCategory, on_delete=models.PROTECT, null=True, blank=True, related_name='clothes',
    )
    name = models.CharField(max_length=255)
    description = models.TextField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    # Optional top of a price range (price is the bottom). Null = a single fixed price.
    max_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    image = models.ImageField(upload_to="clothes_images/", null=True, blank=True)
    is_published = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    # Inventory fields
    stock_quantity = models.PositiveIntegerField(default=0)
    cost_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    reorder_level = models.PositiveIntegerField(default=5)

    # ⭐ Ratings (stored like Product/Handbag)
    average_rating = models.FloatField(default=0.0)

    def __str__(self):
        return self.name

    @property
    def is_low_stock(self):
        return self.stock_quantity <= self.reorder_level

    @property
    def inventory_value(self):
        return self.stock_quantity * self.cost_price

    # ⭐ Ratings helpers (like Product/Handbag)
    def update_average_rating(self):
        avg_rating = self.ratings.aggregate(Avg('rating'))['rating__avg']
        self.average_rating = avg_rating if avg_rating is not None else 0.0
        self.save()

    def get_average_rating(self):
        ratings = self.ratings.all()
        if ratings.exists():
            return round(sum(r.rating for r in ratings) / ratings.count(), 1)
        return 0.0


class ClothesRating(models.Model):
    clothes = models.ForeignKey(Clothes, on_delete=models.CASCADE, related_name='ratings')
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    rating = models.IntegerField(
        default=0,
        validators=[MinValueValidator(1), MaxValueValidator(5)]
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        self.clothes.update_average_rating()

    def __str__(self):
        return f"{self.clothes.name} - {self.user.username}: {self.rating} stars"


class Rating(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='ratings')
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    value = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(5)],
        help_text="Rate between 1 (worst) and 5 (best)",
        default=0
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        # fixed: field is "value", not "rating"
        return f"{self.product.name} - {self.user.username}: {self.value} stars"


class UserProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    login_count = models.PositiveIntegerField(default=0)
    added_by = models.ForeignKey(User, null=True, blank=True, related_name='added_admins', on_delete=models.SET_NULL)
    avatar = models.ImageField(upload_to='avatars/', null=True, blank=True)
    bio = models.CharField(max_length=200, blank=True, default='')
    phone = models.CharField(max_length=20, blank=True, default='')

    def __str__(self):
        return self.user.username


class Customer(models.Model):
    """One record per person we can identify by phone. user is null for walk-ins ("Customer not in App")."""
    phone = models.CharField(max_length=20, unique=True)  # normalized, +2547XXXXXXXX
    name = models.CharField(max_length=255, blank=True)
    user = models.OneToOneField(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='customer')
    # A registered user whose self-entered profile phone matches. Never trusted until an admin confirms.
    possible_user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='possible_customers')
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def is_in_app(self):
        return self.user_id is not None

    def __str__(self):
        return f"{self.name or 'Customer'} ({self.phone})"


class LoginEvent(models.Model):
    """One successful login. Counting detail starts when this table was introduced (UserProfile.login_count
    still holds the older lifetime total). Token refreshes, failed logins and sign-ups are not logins."""
    SOURCES = [('web', 'Website'), ('app', 'App')]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='login_events')
    source = models.CharField(max_length=10, choices=SOURCES)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.user.username} via {self.source} at {self.created_at:%Y-%m-%d %H:%M}"


class Wishlist(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='wishlist')
    products = models.ManyToManyField(Product, blank=True, related_name='wishlisted_by')
    handbags = models.ManyToManyField('Handbag', blank=True, related_name='wishlisted_by')
    clothes = models.ManyToManyField('Clothes', blank=True, related_name='wishlisted_by')

    def __str__(self):
        return f"{self.user.username}'s Wishlist"


class Handbag(models.Model):
    name = models.CharField(max_length=255)
    description = models.TextField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    # Optional top of a price range (price is the bottom). Null = a single fixed price.
    max_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    image = models.ImageField(upload_to="handbag_images/", null=True, blank=True)
    is_published = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    average_rating = models.FloatField(default=0.0)

    # Inventory fields
    stock_quantity = models.PositiveIntegerField(default=0)
    cost_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    reorder_level = models.PositiveIntegerField(default=5)
    updated_at = models.DateTimeField(auto_now=True, null=True, blank=True)

    def __str__(self):
        return self.name

    def update_average_rating(self):
        avg_rating = self.ratings.aggregate(Avg('rating'))['rating__avg']
        self.average_rating = avg_rating if avg_rating is not None else 0.0
        self.save()

    def get_average_rating(self):
        ratings = self.ratings.all()
        if ratings.exists():
            return round(sum(r.rating for r in ratings) / ratings.count(), 1)
        return 0.0


class HandbagRating(models.Model):
    handbag = models.ForeignKey(Handbag, on_delete=models.CASCADE, related_name='ratings')
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    rating = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        self.handbag.update_average_rating()


class Service(models.Model):
    name = models.CharField(max_length=255)
    short_description = models.TextField()
    full_description = models.TextField()
    price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    price_from = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    price_to = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    image = models.ImageField(upload_to='services/', null=True, blank=True)
    average_rating = models.FloatField(default=0.0)
    # Percent of the price a commission worker earns for doing this service (e.g. 40, 50). Null = no commission.
    commission_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True,
                                          validators=[MinValueValidator(0), MaxValueValidator(100)])

    def __str__(self):
        return self.name

    def update_average_rating(self):
        avg_rating = self.ratings.aggregate(Avg('rating'))['rating__avg']
        self.average_rating = avg_rating if avg_rating is not None else 0.0
        self.save()


class ServiceSale(models.Model):
    """A salon service that was performed and paid for (Kenrish Beauty revenue).

    Saving (or editing) one keeps a single matching CashFlow revenue row in sync;
    deleting it removes that row via the CASCADE on CashFlow.reference_service_sale.
    """
    PAYMENT_CHOICES = [
        ('cash', 'Cash'),
        ('mpesa', 'M-Pesa'),
        ('card', 'Card'),
        ('other', 'Other'),
    ]

    service = models.ForeignKey(Service, on_delete=models.SET_NULL, null=True, blank=True, related_name='sales')
    # Snapshot so the record survives the service being renamed or deleted.
    service_name = models.CharField(max_length=255)
    amount = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(0)])
    payment_method = models.CharField(max_length=10, choices=PAYMENT_CHOICES, default='cash')
    customer_name = models.CharField(max_length=255, blank=True)
    customer_phone = models.CharField(max_length=20, blank=True)
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.SET_NULL, related_name='service_sales')
    # Who did the service. A commission worker earns commission_rate% of the amount, posted as a Commission expense.
    worker = models.ForeignKey('Employee', null=True, blank=True, on_delete=models.SET_NULL, related_name='service_sales')
    # The service's rate when the work was done, so changing a rate later does not rewrite past pay.
    # Cleared (and taken again from the service) when the service or the worker of a sale changes.
    commission_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    commission_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # Deposits and installments: the money comes in as ServiceSalePayment rows, each one revenue on the day paid.
    # amount_paid is their sum (app1/service_payments.py keeps it up to date). Balance = amount - amount_paid.
    amount_paid = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    notes = models.TextField(blank=True)
    served_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-served_at', '-id']

    def save(self, *args, **kwargs):
        if not self.service_name and self.service_id:
            self.service_name = self.service.name
        if self.customer_id is None:
            from .customers import resolve_customer  # customers.py imports models
            self.customer = resolve_customer(self.customer_name, self.customer_phone)
        before = (None if self.pk is None else
                  ServiceSale.objects.filter(pk=self.pk).values('amount', 'amount_paid', 'served_at').first())
        self._compute_commission()
        super().save(*args, **kwargs)
        self._sync_commission_expense()
        # Revenue is the payments, each dated when paid. A new sale is paid in full unless _paid_now says otherwise.
        from .service_payments import after_service_sale_saved  # service_payments.py imports models
        after_service_sale_saved(self, before, getattr(self, '_paid_now', None))

    @property
    def balance(self):
        return Decimal(self.amount) - Decimal(self.amount_paid)

    def _compute_commission(self):
        earns = self.worker is not None and self.worker.pay_type == 'commission'
        if not earns:
            self.commission_rate = None
        elif self.commission_rate is None and self.service is not None:
            self.commission_rate = self.worker.rate_for(self.service)
        rate = self.commission_rate if earns else None
        self.commission_amount = (Decimal(self.amount) * rate / 100).quantize(Decimal('0.01'), ROUND_HALF_UP) \
            if rate else Decimal('0.00')

    def _sync_commission_expense(self):
        if self.commission_amount > 0:
            Expense.objects.update_or_create(service_sale=self, defaults={
                'description': f'Commission: {self.worker.name} ({self.service_name})',
                'amount': self.commission_amount,
                'category': 'Commission',
                'shop': 'beauty',
                'date_purchased': timezone.localdate(self.served_at),
                'created_by': self.created_by,
            })
        else:
            Expense.objects.filter(service_sale=self).delete()

    def __str__(self):
        return f'{self.service_name} - Ksh {self.amount}'


class GalleryImage(models.Model):
    SERVICE_CHOICES = [
        ('hairdressing', 'Hairdressing'),
        ('barber', 'Barber'),
        ('nails', 'Nails'),
        ('manicure', 'Manicure'),
        ('pedicure', 'Pedicure'),
    ]
    SHOP_CHOICES = [
        ('beauty', 'Beauty'),
        ('fashion', 'Fashion'),
    ]
    service = models.CharField(max_length=20, choices=SERVICE_CHOICES, blank=True, null=True)
    shop = models.CharField(max_length=20, choices=SHOP_CHOICES, default='beauty')
    file = models.FileField(upload_to='gallery/', null=True, blank=True)
    description = models.CharField(max_length=255, blank=True)
    uploaded_at = models.DateTimeField(auto_now_add=True)

    def is_image(self):
        return self.file and self.file.name and self.file.name.lower().endswith(('.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.heic', '.heif'))

    def is_video(self):
        return self.file and self.file.name and self.file.name.lower().endswith(('.mp4', '.mov', '.avi', '.webm', '.mkv'))

    def __str__(self):
        return f"{self.get_service_display()} - {self.description[:30]}"

    @property
    def like_count(self):
        return self.likes.count()

    def is_liked_by(self, user):
        if user.is_authenticated:
            return self.likes.filter(user=user).exists()
        return False


class Offer(models.Model):
    name = models.CharField(max_length=100)
    image = models.ImageField(upload_to='offers/')
    description = models.TextField()
    offer_price = models.DecimalField(max_digits=10, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class InventoryTransaction(models.Model):
    TRANSACTION_TYPES = [
        ('IN', 'Stock In'),
        ('OUT', 'Stock Out'),
        ('SALE', 'Sale'),
        ('RETURN', 'Return'),
        ('ADJUSTMENT', 'Adjustment'),  # treat quantity as delta (+/-)
    ]

    product = models.ForeignKey(Product, on_delete=models.CASCADE, null=True, blank=True)
    handbag = models.ForeignKey(Handbag, on_delete=models.CASCADE, null=True, blank=True)
    clothes = models.ForeignKey(Clothes, on_delete=models.CASCADE, null=True, blank=True)  # ✅ include clothes

    transaction_type = models.CharField(max_length=20, choices=TRANSACTION_TYPES)
    quantity = models.IntegerField()
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    total_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    def _target_item(self):
        return self.product or self.handbag or self.clothes

    def save(self, *args, **kwargs):
        self.total_cost = self.quantity * self.unit_cost

        is_new = self.pk is None
        # inventory.add_stock / record_sale set this flag to take ownership of stock adjustment
        skip = getattr(self, '_skip_stock_adjustment', False)
        super().save(*args, **kwargs)

        if is_new and not skip:
            item = self._target_item()
            if item and hasattr(item, 'stock_quantity'):
                if self.transaction_type in ['IN', 'RETURN']:
                    item.stock_quantity = max(0, item.stock_quantity + max(self.quantity, 0))
                elif self.transaction_type in ['OUT', 'SALE']:
                    item.stock_quantity = max(0, item.stock_quantity - max(self.quantity, 0))
                elif self.transaction_type == 'ADJUSTMENT':
                    item.stock_quantity = max(0, item.stock_quantity + self.quantity)
                item.save()

    def __str__(self):
        item = self._target_item()
        name = item.name if item else "Unknown"
        return f"{self.get_transaction_type_display()} - {name} ({self.quantity})"


class Sale(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, null=True, blank=True)
    handbag = models.ForeignKey(Handbag, on_delete=models.CASCADE, null=True, blank=True)
    clothes = models.ForeignKey(Clothes, on_delete=models.CASCADE, null=True, blank=True)  # ✅ include clothes
    quantity = models.PositiveIntegerField()
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    customer_name = models.CharField(max_length=255, blank=True)
    customer_phone = models.CharField(max_length=20, blank=True)
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.SET_NULL, related_name='sales')
    payment_method = models.CharField(max_length=10, choices=ServiceSale.PAYMENT_CHOICES, default='cash')
    # Credit and installments: the money comes in as SalePayment rows (each one is revenue on the day paid).
    # amount_paid is their sum, kept up to date by inventory.py. Balance = total_amount - amount_paid.
    amount_paid = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # False while the item is set aside for the customer (stock already taken out) but not yet picked up.
    collected = models.BooleanField(default=True)
    collected_at = models.DateTimeField(null=True, blank=True)
    # Set when the customer backs out: the stock goes back and the sale stops counting as a sale.
    cancelled_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    # When the sale happened. auto_now_add, so backdating or correcting it goes through update() (inventory.py).
    created_at = models.DateTimeField(auto_now_add=True)

    def _target_item(self):
        return self.product or self.handbag or self.clothes

    def save(self, *args, **kwargs):
        self.total_amount = self.quantity * self.unit_price
        is_new = self.pk is None
        # inventory.record_sale sets this flag to take ownership of stock/cashflow handling
        skip = getattr(self, '_skip_stock_adjustment', False)
        super().save(*args, **kwargs)

        if is_new and not skip:
            item = self._target_item()
            if item and hasattr(item, 'stock_quantity'):
                item.stock_quantity = max(0, item.stock_quantity - self.quantity)
                item.save()

            # Paid in full on the spot: one payment, which is the revenue. Product = Beauty; Handbag/Clothes = Fashion.
            payment = SalePayment.objects.create(sale=self, amount=self.total_amount, method=self.payment_method,
                                                 paid_at=self.created_at, created_by=self.created_by)
            CashFlow.objects.create(
                transaction_type='REVENUE',
                shop='beauty' if self.product else 'fashion',
                amount=self.total_amount,
                description=f"Sale: {self._target_item().name if self._target_item() else 'Item'} x{self.quantity}",
                reference_sale=self,
                reference_sale_payment=payment,
                created_by=self.created_by
            )
            Sale.objects.filter(pk=self.pk).update(amount_paid=self.total_amount)
            self.amount_paid = self.total_amount

    @property
    def balance(self):
        return Decimal(self.total_amount) - Decimal(self.amount_paid)

    def __str__(self):
        item = self._target_item()
        return f"Sale - {(item.name if item else 'Item')} x{self.quantity}"


class SalePayment(models.Model):
    """Money received for a sale: the whole price for an ordinary sale, or one deposit or installment.
    Each payment has its own CashFlow revenue row dated when it was paid (inventory.py keeps them in step)."""
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='payments')
    amount = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(0)])
    method = models.CharField(max_length=10, choices=ServiceSale.PAYMENT_CHOICES, default='cash')
    paid_at = models.DateTimeField(default=timezone.now)
    note = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['paid_at', 'id']

    def __str__(self):
        return f'Payment of Ksh {self.amount} for sale #{self.sale_id}'


class AuditEntry(models.Model):
    """Permanent record of a correction or deletion made by an admin (non-repudiation): who, when, and
    the values before and after. Snapshots only, so entries outlive the object and the actor's account.
    Never purged (unlike ActivityLog)."""
    ACTIONS = [('edit', 'Edit'), ('delete', 'Delete')]

    kind = models.CharField(max_length=30, db_index=True)   # 'expense', 'employee', 'customer', ...
    object_ref = models.PositiveIntegerField()
    object_label = models.CharField(max_length=255, blank=True)
    action = models.CharField(max_length=10, choices=ACTIONS)
    actor = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='audit_entries')
    actor_username = models.CharField(max_length=150)
    before = models.JSONField(null=True)
    after = models.JSONField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['kind', 'object_ref'])]

    def __str__(self):
        return f"{self.actor_username} {self.action} {self.kind} #{self.object_ref}"


class SaleEdit(models.Model):
    """Permanent audit row for a correction to a recorded sale (non-repudiation).
    Unlike ActivityLog this is never purged, and it keeps its own snapshots so it survives
    the sale or the editor's account being deleted."""
    sale = models.ForeignKey(Sale, on_delete=models.SET_NULL, null=True, blank=True, related_name='edits')
    sale_ref = models.PositiveIntegerField()  # the sale's id at the time, kept after the sale is gone
    item_name = models.CharField(max_length=255, blank=True)
    editor = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='sale_edits')
    editor_username = models.CharField(max_length=150)
    before = models.JSONField()
    after = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        return f"Edit of sale #{self.sale_ref} by {self.editor_username}"


# Add inventory properties to Product and Handbag models (Clothes defines its own)
def is_low_stock_property(self):
    return hasattr(self, 'stock_quantity') and hasattr(self, 'reorder_level') and self.stock_quantity <= self.reorder_level


def inventory_value_property(self):
    if hasattr(self, 'stock_quantity') and hasattr(self, 'cost_price'):
        return self.stock_quantity * self.cost_price
    return 0


# Attach properties
Product.is_low_stock = property(is_low_stock_property)
Product.inventory_value = property(inventory_value_property)
Handbag.is_low_stock = property(is_low_stock_property)
Handbag.inventory_value = property(inventory_value_property)


class CashFlow(models.Model):
    TRANSACTION_TYPES = [
        ('REVENUE', 'Revenue'),
        ('EXPENSE', 'Expense'),
    ]
    SHOP_CHOICES = [
        ('beauty', 'Beauty'),
        ('fashion', 'Fashion'),
    ]

    transaction_type = models.CharField(max_length=20, choices=TRANSACTION_TYPES)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    description = models.CharField(max_length=255)
    # Nullable: rows created before this field existed have no shop attribution
    # and are treated as legacy Fashion revenue by the analytics layer.
    shop = models.CharField(max_length=20, choices=SHOP_CHOICES, null=True, blank=True)
    reference_sale = models.ForeignKey(Sale, on_delete=models.CASCADE, null=True, blank=True)
    reference_sale_payment = models.OneToOneField(SalePayment, on_delete=models.CASCADE, null=True, blank=True,
                                                  related_name='cashflow')
    reference_service_sale = models.ForeignKey('ServiceSale', on_delete=models.CASCADE, null=True, blank=True)
    reference_service_payment = models.OneToOneField('ServiceSalePayment', on_delete=models.CASCADE, null=True,
                                                     blank=True, related_name='cashflow')
    reference_transaction = models.ForeignKey(InventoryTransaction, on_delete=models.CASCADE, null=True, blank=True)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.get_transaction_type_display()} - Ksh {self.amount}"


class GalleryLike(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    gallery_image = models.ForeignKey(GalleryImage, on_delete=models.CASCADE, related_name='likes')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('user', 'gallery_image')

    def __str__(self):
        return f"{self.user.username} likes {self.gallery_image.description[:20]}"


WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']


def default_schedule():
    """Mon-Sat 08:00-17:00, Sunday off. A day is None when the employee is off."""
    return {d: ({'from': '08:00', 'to': '17:00'} if d != 'sun' else None) for d in WEEKDAYS}


class Employee(models.Model):
    """Staff member. Salary posts monthly as a Salaries expense (see payroll.py). Admin-only data."""
    SHOP_CHOICES = [('beauty', 'Beauty'), ('fashion', 'Fashion'), ('both', 'Both shops')]
    # Commission workers are not salaried: they earn a share of each service they do (ServiceSale.worker).
    PAY_TYPES = [('salary', 'Salary'), ('commission', 'Commission')]

    name = models.CharField(max_length=255)
    phone = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)  # last working day; null = still employed
    monthly_salary = models.DecimalField(max_digits=10, decimal_places=2, default=0)  # 0 for commission workers
    pay_type = models.CharField(max_length=10, choices=PAY_TYPES, default='salary')
    shop = models.CharField(max_length=10, choices=SHOP_CHOICES, default='both')
    schedule = models.JSONField(default=default_schedule)
    # The salon services they do, each optionally with their own commission rate (see EmployeeService).
    services = models.ManyToManyField(Service, through='EmployeeService', blank=True, related_name='workers')
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name

    def does(self, service):
        """Whether they can be credited with this service. Nobody's services set yet = any service (older records)."""
        links = self.service_links.all()
        return not links or any(link.service_id == service.pk for link in links)

    def rate_for(self, service):
        """Their commission percent for this service: their own rate if set, else the service's standard rate."""
        for link in self.service_links.all():
            if link.service_id == service.pk and link.commission_rate is not None:
                return link.commission_rate
        return service.commission_rate

    def is_active_on(self, day):
        return self.start_date <= day and (self.end_date is None or day <= self.end_date)

    @property
    def off_days(self):
        return [d for d in WEEKDAYS if not self.schedule.get(d)]


class ServiceSalePayment(models.Model):
    """Money received for a service: the whole price, or one deposit or installment. Each payment has its own
    CashFlow revenue row dated when it was paid (app1/service_payments.py keeps them in step)."""
    service_sale = models.ForeignKey(ServiceSale, on_delete=models.CASCADE, related_name='payments')
    amount = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(0)])
    method = models.CharField(max_length=10, choices=ServiceSale.PAYMENT_CHOICES, default='cash')
    paid_at = models.DateTimeField(default=timezone.now)
    note = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['paid_at', 'id']

    def __str__(self):
        return f'Payment of Ksh {self.amount} for service sale #{self.service_sale_id}'


class EmployeeService(models.Model):
    """A salon service an employee does. commission_rate is their own percent for it (a senior stylist may earn
    more than a junior one); null means the service's standard rate. Only matters for commission workers."""
    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='service_links')
    service = models.ForeignKey(Service, on_delete=models.CASCADE, related_name='employee_links')
    commission_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True,
                                          validators=[MinValueValidator(0), MaxValueValidator(100)])

    class Meta:
        constraints = [models.UniqueConstraint(fields=['employee', 'service'], name='unique_employee_service')]
        ordering = ['service__name']

    def __str__(self):
        return f'{self.employee.name}: {self.service.name}'


# What an expense can be filed under. 'Stock Purchase' is written by add_stock and stays valid for old rows.
EXPENSE_CATEGORIES = [
    'Beauty Products', 'Fashion (Clothes)', 'Fashion (Handbags)',
    'Rent', 'Electricity', 'Water', 'Equipment', 'Salaries', 'Commission', 'Other',
]


class RecurringExpense(models.Model):
    """A cost that repeats monthly (rent, electricity...). Fixed ones post themselves with their amount;
    variable ones post an entry with no amount that the admin fills in when the bill arrives."""
    KINDS = [('fixed', 'Fixed amount'), ('variable', 'Variable amount')]

    name = models.CharField(max_length=255)
    category = models.CharField(max_length=100, default='Other')
    shop = models.CharField(max_length=20, choices=[('beauty', 'Beauty'), ('fashion', 'Fashion')], null=True, blank=True)
    kind = models.CharField(max_length=10, choices=KINDS, default='fixed')
    amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)  # fixed kind only
    start_date = models.DateField(default=timezone.localdate)  # first month it posts
    active = models.BooleanField(default=True)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class Expense(models.Model):
    description = models.CharField(max_length=255)
    # Null = awaiting the bill (a variable recurring cost). Sum() skips nulls, so it stays out of totals.
    amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    category = models.CharField(max_length=100, default='General')
    # Null = shared/unattributed: counted in the Executive totals only.
    shop = models.CharField(max_length=20, choices=[('beauty', 'Beauty'), ('fashion', 'Fashion')], null=True, blank=True)
    # When the money was actually spent (a bale bought last week is entered today). Analytics use this,
    # not created_at, which is only when the row was typed in.
    date_purchased = models.DateField(default=timezone.localdate)
    note = models.TextField(blank=True)
    # Set when a RecurringExpense posted this row; (recurring, period) is unique so posting is idempotent.
    recurring = models.ForeignKey(RecurringExpense, null=True, blank=True, on_delete=models.SET_NULL, related_name='expenses')
    period = models.DateField(null=True, blank=True)  # first day of the month this row covers
    # Set when payroll posted this row (a month's salary for that employee).
    employee = models.ForeignKey(Employee, null=True, blank=True, on_delete=models.SET_NULL, related_name='salary_expenses')
    # Set when a service sale by a commission worker posted this row; kept in step by ServiceSale.save().
    service_sale = models.OneToOneField(ServiceSale, null=True, blank=True, on_delete=models.CASCADE, related_name='commission_expense')
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)

    def __str__(self):
        return f"{self.description} - Ksh {self.amount}"

    class Meta:
        ordering = ['-date_purchased', '-created_at']
        constraints = [
            models.UniqueConstraint(fields=['recurring', 'period'], name='unique_recurring_period',
                                    condition=models.Q(recurring__isnull=False)),
            models.UniqueConstraint(fields=['employee', 'period'], name='unique_employee_period',
                                    condition=models.Q(employee__isnull=False)),
        ]


class Invoice(models.Model):
    invoice_number = models.CharField(max_length=30, unique=True, editable=False)
    customer_name = models.CharField(max_length=255)
    customer_phone = models.CharField(max_length=20)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)
    grand_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    def save(self, *args, **kwargs):
        if not self.invoice_number:
            local_today = timezone.localdate()
            today = local_today.strftime('%Y%m%d')
            count = Invoice.objects.filter(created_at__date=local_today).count() + 1
            self.invoice_number = f'KRC-{today}-{count:04d}'
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.invoice_number} - {self.customer_name}"

    class Meta:
        ordering = ['-created_at']


class InvoiceItem(models.Model):
    ITEM_TYPES = [('product', 'Beauty product'), ('handbag', 'Handbag'), ('clothes', 'Clothes'), ('service', 'Salon service')]
    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name='items')
    item_type = models.CharField(max_length=10, choices=ITEM_TYPES)
    product = models.ForeignKey('Product', null=True, blank=True, on_delete=models.SET_NULL)
    handbag = models.ForeignKey('Handbag', null=True, blank=True, on_delete=models.SET_NULL)
    clothes = models.ForeignKey('Clothes', null=True, blank=True, on_delete=models.SET_NULL)
    service = models.ForeignKey('Service', null=True, blank=True, on_delete=models.SET_NULL)
    # Name and category as billed, so an issued invoice reads the same after the item is renamed or deleted.
    # Blank on rows from before these fields existed: the serializer falls back to the linked item.
    item_name = models.CharField(max_length=255, blank=True)
    category = models.CharField(max_length=120, blank=True)
    quantity = models.PositiveIntegerField()
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    subtotal = models.DecimalField(max_digits=10, decimal_places=2)

    def linked_item(self):
        return self.product or self.handbag or self.clothes or self.service

    def category_label(self):
        """'Beauty product', 'Handbag', 'Clothes · Women' or 'Salon service'."""
        label = self.get_item_type_display()
        if self.clothes_id and self.clothes.category_id:
            label = f'{label} · {self.clothes.category.name}'
        return label

    def save(self, *args, **kwargs):
        self.subtotal = self.quantity * self.unit_price
        item = self.linked_item()
        if item and not self.item_name:
            self.item_name = item.name
        if not self.category:
            self.category = self.category_label()
        super().save(*args, **kwargs)

    def __str__(self):
        item = self.linked_item()
        name = self.item_name or (item.name if item else 'Unknown')
        return f"{self.invoice.invoice_number} - {name} x{self.quantity}"


class SlotConfiguration(models.Model):
    """Per-service booking slot configuration. Controls worker count, duration, and hours."""

    service = models.OneToOneField('Service', on_delete=models.CASCADE, related_name='slot_config')
    worker_count = models.PositiveIntegerField(default=1, help_text='Max simultaneous bookings (= number of workers)')
    slot_duration_minutes = models.PositiveIntegerField(default=30, help_text='Appointment duration in minutes')
    start_time = models.TimeField(default='08:00')
    end_time = models.TimeField(default='20:00')
    # List of weekday ints: 0=Mon … 6=Sun. Empty = all days.
    active_days = models.JSONField(default=list, help_text='Active weekdays (0=Mon, 5=Sat, 6=Sun)')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['service__name']

    def __str__(self):
        return f'{self.service.name}: {self.worker_count} worker(s), {self.slot_duration_minutes}min slots'

    def is_day_active(self, date):
        if not self.active_days:
            return True
        return date.weekday() in self.active_days

    def generate_slots(self, date):
        """Return list of HH:MM strings for a given date according to this config."""
        from datetime import datetime, timedelta
        if not self.is_day_active(date):
            return []
        slots = []
        current = datetime.combine(date, self.start_time)
        end = datetime.combine(date, self.end_time)
        delta = timedelta(minutes=self.slot_duration_minutes)
        while current < end:
            slots.append(current.strftime('%H:%M'))
            current += delta
        return slots


class Order(models.Model):
    STATUS_PENDING = 'PENDING'
    STATUS_CONFIRMED = 'CONFIRMED'
    STATUS_COMPLETED = 'COMPLETED'
    STATUS_CANCELLED = 'CANCELLED'

    STATUS_CHOICES = [
        (STATUS_PENDING, 'Pending'),
        (STATUS_CONFIRMED, 'Confirmed'),
        (STATUS_COMPLETED, 'Completed'),
        (STATUS_CANCELLED, 'Cancelled'),
    ]

    customer = models.ForeignKey(User, on_delete=models.CASCADE, related_name='orders')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_PENDING)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    notes = models.TextField(blank=True)
    admin_notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'Order #{self.id} by {self.customer.username} ({self.get_status_display()})'


class OrderItem(models.Model):
    ITEM_TYPES = [('product', 'Product'), ('handbag', 'Handbag'), ('clothes', 'Clothes')]

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('Product', null=True, blank=True, on_delete=models.SET_NULL)
    handbag = models.ForeignKey('Handbag', null=True, blank=True, on_delete=models.SET_NULL)
    clothes = models.ForeignKey('Clothes', null=True, blank=True, on_delete=models.SET_NULL)
    item_type = models.CharField(max_length=10, choices=ITEM_TYPES)
    item_name = models.CharField(max_length=255)
    quantity = models.PositiveIntegerField(default=1)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    subtotal = models.DecimalField(max_digits=10, decimal_places=2)

    def _target_item(self):
        return self.product or self.handbag or self.clothes

    def save(self, *args, **kwargs):
        self.subtotal = self.quantity * self.unit_price
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.item_name} x{self.quantity}'


class Reservation(models.Model):
    STATUS_PENDING = 'PENDING'
    STATUS_APPROVED = 'APPROVED'
    STATUS_REJECTED = 'REJECTED'
    STATUS_CANCELLED = 'CANCELLED'

    STATUS_CHOICES = [
        (STATUS_PENDING, 'Pending'),
        (STATUS_APPROVED, 'Approved'),
        (STATUS_REJECTED, 'Rejected'),
        (STATUS_CANCELLED, 'Cancelled'),
    ]

    customer = models.ForeignKey(User, on_delete=models.CASCADE, related_name='reservations')
    service = models.ForeignKey(Service, on_delete=models.SET_NULL, null=True, blank=True, related_name='reservations')
    reservation_date = models.DateField()
    reservation_time = models.TimeField()
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_PENDING)
    admin_notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['reservation_date', 'reservation_time']

    def __str__(self):
        return f"{self.customer.username} - {self.reservation_date} {self.reservation_time} ({self.get_status_display()})"


class PasswordChangeCode(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='pw_change_code')
    code = models.CharField(max_length=6)
    new_password = models.CharField(max_length=255)
    expires_at = models.DateTimeField()

    def is_expired(self):
        return timezone.now() > self.expires_at


class ActivityLog(models.Model):
    """One thing a visitor or user did: pages seen, products viewed, logins and write actions.
    Used by the admin Activity Logs page for security and usage monitoring."""
    EVENT_CHOICES = [
        ('page_view', 'Page view'),
        ('product_view', 'Product view'),
        ('login', 'Login'),
        ('login_failed', 'Failed login'),
        ('register', 'Sign-up'),
        ('action', 'Action'),
    ]

    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='activity_logs')
    # Snapshot: stays readable after the account is deleted or anonymised.
    username = models.CharField(max_length=150, blank=True)
    # Random id generated by the browser, to tell anonymous visitors apart.
    client_id = models.CharField(max_length=64, blank=True)
    event = models.CharField(max_length=20, choices=EVENT_CHOICES)
    path = models.CharField(max_length=500, blank=True)
    method = models.CharField(max_length=10, blank=True)
    status_code = models.PositiveSmallIntegerField(null=True, blank=True)
    object_type = models.CharField(max_length=20, blank=True)
    object_id = models.PositiveIntegerField(null=True, blank=True)
    object_name = models.CharField(max_length=255, blank=True)
    detail = models.CharField(max_length=255, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['event', 'created_at'])]

    def __str__(self):
        return f"{self.username or 'anonymous'} - {self.event} - {self.path}"


class CustomerReview(models.Model):
    """A testimonial the admin adds (from a customer's feedback) to show on the home page."""
    SHOP_CHOICES = [('beauty', 'Beauty'), ('fashion', 'Fashion')]

    customer_name = models.CharField(max_length=100)
    # Short descriptor shown under the name, e.g. "Braids client".
    customer_label = models.CharField(max_length=100, blank=True)
    text = models.TextField()
    rating = models.PositiveSmallIntegerField(default=5, validators=[MinValueValidator(1), MaxValueValidator(5)])
    shop = models.CharField(max_length=20, choices=SHOP_CHOICES, blank=True)
    is_published = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        return f'{self.customer_name} ({self.rating}/5)'



class HolidayBanner(models.Model):
    """A festive message shown above the home-page hero between two dates (Nairobi time, inclusive)."""
    THEMES = [
        ('christmas', 'Christmas'), ('newyear', 'New Year'), ('valentine', 'Valentine'),
        ('kenya', 'Kenya national'), ('easter', 'Easter'), ('eid', 'Eid / Ramadan'),
        ('diwali', 'Diwali'), ('halloween', 'Halloween'), ('mothers', "Mother's Day"),
        ('fathers', "Father's Day"), ('women', "Women's Day"), ('blackfriday', 'Black Friday'),
        ('lunar', 'Lunar New Year'), ('mazingira', 'Mazingira / nature'), ('celebration', 'Celebration'),
    ]

    template = models.CharField(max_length=40, blank=True)  # holiday template key it was made from, if any
    theme = models.CharField(max_length=20, choices=THEMES, default='celebration')
    title = models.CharField(max_length=80)
    message = models.CharField(max_length=200, blank=True)
    link_url = models.CharField(max_length=200, blank=True)
    link_label = models.CharField(max_length=40, blank=True)
    image = models.ImageField(upload_to='banners/', blank=True, null=True)
    start_date = models.DateField()
    end_date = models.DateField()
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-start_date', '-id']

    def __str__(self):
        return f'{self.title} ({self.start_date} to {self.end_date})'

    @classmethod
    def current(cls, today=None):
        """The banner live today; when several overlap, the one that started last wins."""
        today = today or timezone.localdate()
        return cls.objects.filter(is_active=True, start_date__lte=today, end_date__gte=today).order_by('-start_date', '-id').first()


class Notification(models.Model):
    """An in-app notification shown in the bell inbox. Lives only in our own database:
    no SMS, email or push service is involved. Kept for 30 days (see app1/notify.py)."""
    KIND_CHOICES = [
        ('booking', 'Booking'),          # customer: request received / confirmed / declined
        ('reminder', 'Reminder'),        # customer: appointment tomorrow
        ('stock', 'Stock'),              # customer: wishlist item back in stock / only 1 left
        ('order', 'Order'),              # customer + staff: order placed / confirmed / cancelled
        ('approval', 'Approval'),        # staff: new booking needs approval (inline approve/decline)
        ('cancel', 'Cancellation'),      # staff: a customer cancelled; slot is free again
        ('inventory', 'Inventory'),      # staff: morning low-stock digest
        ('data', 'Data check'),          # staff: e.g. no expenses recorded this month
        ('security', 'Security'),        # password changed, new admin added
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='notifications')
    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    title = models.CharField(max_length=160)
    body = models.CharField(max_length=300, blank=True)
    # In-app path for the single next step, e.g. "/orders" or "/admin/reservations".
    link = models.CharField(max_length=255, blank=True)
    action_label = models.CharField(max_length=40, blank=True)
    priority = models.BooleanField(default=False)
    # What the notification is about, so the UI can act on it (approve a reservation)
    # and so handled items can be marked read everywhere.
    ref_type = models.CharField(max_length=20, blank=True)
    ref_id = models.PositiveIntegerField(null=True, blank=True)
    thumb = models.CharField(max_length=500, blank=True)
    # Makes scheduled/repeated events idempotent: one row per (user, dedupe_key).
    dedupe_key = models.CharField(max_length=120, blank=True, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['user', 'read_at'])]

    def __str__(self):
        return f'{self.user.username}: {self.title}'


class Announcement(models.Model):
    """One site-wide line shown above the header (an offer, a closure, holiday hours).
    Only the newest active one inside its date window is shown."""
    TONE_CHOICES = [('gold', 'Gold'), ('dark', 'Dark'), ('warning', 'Warning')]

    message = models.CharField(max_length=200)
    tone = models.CharField(max_length=10, choices=TONE_CHOICES, default='gold')
    link_label = models.CharField(max_length=40, blank=True)
    link_url = models.CharField(max_length=255, blank=True)
    dismissible = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        return self.message

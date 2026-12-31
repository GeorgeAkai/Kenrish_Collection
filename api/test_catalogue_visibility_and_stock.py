"""Customers cannot see or buy unpublished (staged) items, and cannot order
more than is in stock."""
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from app1.models import Clothes, Handbag, Order, Product, Wishlist


class UnpublishedItemsTest(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.customer = User.objects.create_user('cust', 'c@x.ke', 'pw-12345678')
        self.staff = User.objects.create_user('staff', 's@x.ke', 'pw-12345678', is_staff=True)
        self.items = {
            'products': Product.objects.create(name='Staged serum', description='x', price=100, stock_quantity=5, is_published=False),
            'handbags': Handbag.objects.create(name='Staged bag', description='x', price=100, stock_quantity=5, is_published=False),
            'clothes': Clothes.objects.create(name='Staged dress', description='x', price=100, stock_quantity=5, is_published=False),
        }
        self.client = APIClient()

    def test_detail_is_404_for_guests_and_customers_but_visible_to_staff(self):
        for kind, item in self.items.items():
            url = f'/api/{kind}/{item.pk}/'
            self.assertEqual(self.client.get(url).status_code, 404, kind)
            self.client.force_authenticate(self.customer)
            self.assertEqual(self.client.get(url).status_code, 404, kind)
            self.client.force_authenticate(self.staff)
            self.assertEqual(self.client.get(url).status_code, 200, kind)
            self.client.force_authenticate(None)

    def test_published_detail_still_works(self):
        item = self.items['products']
        item.is_published = True
        item.save()
        self.assertEqual(self.client.get(f'/api/products/{item.pk}/').status_code, 200)

    def test_cannot_rate_or_wishlist_but_can_remove_from_wishlist(self):
        self.client.force_authenticate(self.customer)
        payload = {'products': {'value': 5}, 'handbags': {'rating': 5}, 'clothes': {'rating': 5}}
        for kind, item in self.items.items():
            self.assertEqual(self.client.post(f'/api/{kind}/{item.pk}/rate/', payload[kind], format='json').status_code, 404, kind)
            self.assertEqual(self.client.post(f'/api/wishlist/{kind}/{item.pk}/').status_code, 404, kind)

        # Saved before it was unpublished: removing it must still work.
        product = self.items['products']
        Wishlist.objects.get_or_create(user=self.customer)[0].products.add(product)
        self.assertEqual(self.client.delete(f'/api/wishlist/products/{product.pk}/').status_code, 200)
        self.assertFalse(Wishlist.objects.get(user=self.customer).products.filter(pk=product.pk).exists())

    def test_cannot_order_unpublished_item(self):
        self.client.force_authenticate(self.customer)
        res = self.client.post('/api/orders/', {'items': [
            {'item_type': 'product', 'item_id': self.items['products'].pk, 'quantity': 1}]}, format='json')
        self.assertEqual(res.status_code, 404)
        self.assertFalse(Order.objects.exists())


class OrderStockTest(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.client = APIClient()
        self.client.force_authenticate(User.objects.create_user('cust', 'c@x.ke', 'pw-12345678'))
        self.bag = Handbag.objects.create(name='Tote', description='x', price=Decimal('2500'), stock_quantity=2)

    def order(self, *lines):
        return self.client.post('/api/orders/', {'items': [
            {'item_type': 'handbag', 'item_id': self.bag.pk, 'quantity': q} for q in lines]}, format='json')

    def test_up_to_stock_is_accepted(self):
        res = self.order(2)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(Order.objects.get().total_amount, Decimal('5000'))

    def test_more_than_stock_is_refused_with_details(self):
        res = self.order(3)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data['code'], 'out_of_stock')
        self.assertEqual(res.data['available'], 2)
        self.assertEqual(res.data['item_name'], 'Tote')
        self.assertIn('Only 2 of Tote left', res.data['detail'])
        self.assertFalse(Order.objects.exists())

    def test_repeated_lines_count_together(self):
        res = self.order(1, 2)
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Order.objects.exists())

    def test_sold_out_message(self):
        self.bag.stock_quantity = 0
        self.bag.save()
        res = self.order(1)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data['detail'], 'Tote is sold out.')

    def test_order_does_not_change_stock(self):
        self.order(1)
        self.bag.refresh_from_db()
        self.assertEqual(self.bag.stock_quantity, 2)

from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from app1.models import Clothes, ClothesCategory, Invoice, Product, Service


class InvoiceAPITest(TestCase):
    """Invoices list each line with its category (Beauty product, Handbag, Clothes · <category>, Salon service)
    and can bill salon services as well as stock items."""

    def setUp(self):
        self.admin = User.objects.create_user(username='admin', password='pass', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.serum = Product.objects.create(name='Serum', description='d', price=Decimal('500'), image='',
                                            stock_quantity=10, cost_price=Decimal('300'), reorder_level=2)
        self.women, _ = ClothesCategory.objects.get_or_create(name='Women')  # seeded by a migration
        self.jacket = Clothes.objects.create(name='Leather Jacket', description='d', price=Decimal('6000'),
                                             category=self.women, stock_quantity=20, cost_price=Decimal('3000'))
        self.braids = Service.objects.create(name='Hairdressing', short_description='s', full_description='f')

    def create(self, items):
        return self.client.post('/api/admin/invoices/', {
            'customer_name': 'Mercy', 'customer_phone': '0712345678', 'items': items,
        }, format='json')

    def test_invoice_lists_product_clothes_and_service_lines_with_categories(self):
        r = self.create([
            {'item_type': 'product', 'item_id': self.serum.id, 'quantity': 2, 'unit_price': '500'},
            {'item_type': 'clothes', 'item_id': self.jacket.id, 'quantity': 1, 'unit_price': '6000'},
            {'item_type': 'service', 'item_id': self.braids.id, 'quantity': 1, 'unit_price': '2500'},
        ])
        self.assertEqual(r.status_code, 201, r.content)
        lines = [(i['item_name'], i['category'], i['subtotal']) for i in r.json()['items']]
        self.assertEqual(lines, [
            ('Serum', 'Beauty product', '1000.00'),
            ('Leather Jacket', 'Clothes · Women', '6000.00'),
            ('Hairdressing', 'Salon service', '2500.00'),
        ])
        self.assertEqual(r.json()['grand_total'], '9500.00')

    def test_issued_invoice_keeps_its_names_after_the_item_is_renamed_or_deleted(self):
        r = self.create([{'item_type': 'service', 'item_id': self.braids.id, 'quantity': 1, 'unit_price': '2500'}])
        inv_id = r.json()['id']
        self.braids.name = 'Braiding'
        self.braids.save()
        self.assertEqual(self.client.get(f'/api/admin/invoices/{inv_id}/').json()['items'][0]['item_name'], 'Hairdressing')
        self.braids.delete()
        item = self.client.get(f'/api/admin/invoices/{inv_id}/').json()['items'][0]
        self.assertEqual((item['item_name'], item['category']), ('Hairdressing', 'Salon service'))

    def test_unknown_item_is_rejected_and_no_invoice_is_left_behind(self):
        r = self.create([{'item_type': 'service', 'item_id': 9999, 'quantity': 1, 'unit_price': '100'}])
        self.assertEqual(r.status_code, 404)
        self.assertIn('Salon service', r.json()['detail'])
        self.assertFalse(Invoice.objects.exists())

    def test_invoices_do_not_change_stock(self):
        self.create([{'item_type': 'product', 'item_id': self.serum.id, 'quantity': 2, 'unit_price': '500'}])
        self.serum.refresh_from_db()
        self.assertEqual(self.serum.stock_quantity, 10)

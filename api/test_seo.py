import tempfile
from decimal import Decimal
from pathlib import Path

from django.test import TestCase, override_settings

from app1.models import Handbag, Product

# Trimmed copy of the head tags in frontend/index.html that kenrish/seo.py rewrites.
INDEX_HTML = """<!doctype html>
<html lang="en">
  <head>
    <title>Kenrish Collection</title>
    <meta name="description" content="Default description" />
    <link rel="canonical" href="https://kenrishcollection.com/" />
    <meta property="og:url" content="https://kenrishcollection.com/" />
    <meta property="og:title" content="Default title" />
    <meta property="og:description" content="Default description" />
    <meta property="og:image" content="https://example.com/logo.jpeg" />
    <meta name="twitter:title" content="Default title" />
    <meta name="twitter:description" content="Default description" />
    <meta name="twitter:image" content="https://example.com/logo.jpeg" />
  </head>
  <body><div id="root"></div></body>
</html>
"""


class SpaMetaTest(TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        Path(tmp.name, 'index.html').write_text(INDEX_HTML, encoding='utf-8')
        override = override_settings(REACT_APP_DIR=Path(tmp.name), SITE_URL='https://shop.test')
        override.enable()
        self.addCleanup(override.disable)

    def get(self, path):
        res = self.client.get(path)
        return res, res.content.decode()

    def test_home_keeps_default_title_with_canonical_from_site_url(self):
        res, html = self.get('/')
        self.assertEqual(res.status_code, 200)
        self.assertIn('<link rel="canonical" href="https://shop.test/" />', html)
        self.assertNotIn('noindex', html)

    def test_static_page_gets_its_own_title_and_canonical(self):
        res, html = self.get('/about')
        self.assertEqual(res.status_code, 200)
        self.assertIn('<title>About Us | Kenrish Collection</title>', html)
        self.assertIn('<link rel="canonical" href="https://shop.test/about" />', html)
        self.assertIn('<meta property="og:url" content="https://shop.test/about" />', html)

    def test_product_page_shows_name_price_and_description_for_link_previews(self):
        p = Product.objects.create(name='Shea Butter <Body> Cream', description='Rich & creamy.', price=Decimal('1500'))
        res, html = self.get(f'/products/{p.pk}')
        self.assertEqual(res.status_code, 200)
        self.assertIn('<title>Shea Butter &lt;Body&gt; Cream | Beauty Products | Kenrish Collection</title>', html)
        self.assertIn('content="KSh 1,500. Rich &amp; creamy."', html)
        self.assertIn('<meta property="og:title" content="Shea Butter &lt;Body&gt; Cream', html)
        self.assertIn(f'<link rel="canonical" href="https://shop.test/products/{p.pk}" />', html)
        # No photo: the default share image stays.
        self.assertIn('content="https://example.com/logo.jpeg"', html)

    def test_price_range_is_shown(self):
        h = Handbag.objects.create(name='Tote', description='', price=Decimal('2000'), max_price=Decimal('3500'))
        _, html = self.get(f'/handbags/{h.pk}')
        self.assertIn('KSh 2,000 to KSh 3,500', html)

    def test_missing_item_is_404_and_noindex(self):
        res, html = self.get('/products/999999')
        self.assertEqual(res.status_code, 404)
        self.assertIn('<meta name="robots" content="noindex" />', html)
        self.assertIn('<div id="root">', html)  # the SPA still renders its own page

    def test_unpublished_item_is_404_noindex_and_does_not_leak_its_name(self):
        p = Product.objects.create(name='Secret Staged Serum', description='x', price=1, is_published=False)
        res, html = self.get(f'/products/{p.pk}')
        self.assertEqual(res.status_code, 404)
        self.assertIn('noindex', html)
        self.assertNotIn('Secret Staged Serum', html)

    def test_private_pages_are_noindex(self):
        for path in ('/cart', '/wishlist', '/orders', '/admin/executive', '/reset-password', '/login'):
            res, html = self.get(path)
            self.assertEqual(res.status_code, 200, path)
            self.assertIn('<meta name="robots" content="noindex" />', html, path)

    def test_unknown_path_is_404_but_still_serves_the_app(self):
        res, html = self.get('/no-such-page')
        self.assertEqual(res.status_code, 404)
        self.assertIn('<div id="root">', html)


@override_settings(SITE_URL='https://shop.test')
class SitemapTest(TestCase):
    def test_lists_public_pages_and_only_published_items(self):
        live = Product.objects.create(name='Live', description='x', price=1)
        staged = Product.objects.create(name='Staged', description='x', price=1, is_published=False)
        bag = Handbag.objects.create(name='Bag', description='x', price=1)
        res = self.client.get('/sitemap.xml')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res['Content-Type'], 'application/xml')
        xml = res.content.decode()
        self.assertIn('<loc>https://shop.test/</loc>', xml)
        self.assertIn('<loc>https://shop.test/beauty/services</loc>', xml)
        self.assertIn(f'<loc>https://shop.test/products/{live.pk}</loc><lastmod>', xml)
        self.assertIn(f'<loc>https://shop.test/handbags/{bag.pk}</loc>', xml)
        self.assertNotIn(f'/products/{staged.pk}<', xml)
        self.assertNotIn('/wishlist', xml)
        self.assertNotIn('/cart', xml)


class ManifestTypeTest(TestCase):
    def test_web_app_manifest_is_sent_as_manifest_json(self):
        from whitenoise.middleware import WhiteNoiseMiddleware
        whitenoise = WhiteNoiseMiddleware(lambda request: None)
        self.assertEqual(whitenoise.media_types.get_type('manifest.webmanifest'), 'application/manifest+json')

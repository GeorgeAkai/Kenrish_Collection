"""Search-engine and link-preview support for the React SPA.

Every SPA URL is answered with the same frontend/dist/index.html. Google runs
the JavaScript, but WhatsApp, Facebook, X and most other link previewers do
not: they only read the HTML the server sends. So before index.html goes out,
render_spa_index() rewrites its <title>, description, canonical link and
OpenGraph/Twitter tags to match the requested page (a product's own name,
description, price and photo for product links).

sitemap_xml() lists the public pages and every published catalogue item.
The frontend's usePageMeta hook keeps the same tags in step during in-app
navigation.
"""
import re
from xml.sax.saxutils import escape as xml_escape

from django.conf import settings
from django.http import HttpResponse
from django.utils.html import escape

from app1.models import Clothes, Handbag, Product

SITE_NAME = 'Kenrish Collection'
DEFAULT_TITLE = 'Kenrish Collection | Beauty Salon & Fashion Boutique, Nakuru'
DEFAULT_DESCRIPTION = ("Kenrish Collection, Nakuru's premier beauty salon and fashion boutique. Shop handbags, "
                       "clothing, and beauty products, or book salon services online.")

# Public pages: path -> (title, description). Titles get " | Kenrish Collection".
STATIC_PAGES = {
    '/': (None, DEFAULT_DESCRIPTION),
    '/beauty': ('Beauty Salon in Nakuru', 'Hairdressing, barbering, nails and beauty products at Kenrish Collection, Shabaab, Nakuru.'),
    '/beauty/services': ('Salon Services & Booking', 'See salon services and prices, then book an appointment online at Kenrish Collection, Nakuru.'),
    '/beauty/products': ('Beauty Products', 'Cosmetics, skincare and beauty essentials at Kenrish Collection, Nakuru.'),
    '/beauty/gallery': ('Salon Gallery', 'Hairstyles, nails and looks from the Kenrish Collection salon in Nakuru.'),
    '/beauty/reservations': ('Book an Appointment', 'Pick a day and time for your salon visit at Kenrish Collection, Nakuru.'),
    '/fashion': ('Fashion Boutique', 'Clothes and handbags from the Kenrish Collection boutique in Nakuru.'),
    '/clothes': ('Clothing', "Women's clothing from the Kenrish Collection boutique in Nakuru."),
    '/handbags': ('Handbags', 'Handbags from the Kenrish Collection boutique in Nakuru.'),
    '/products': ('Beauty Products', 'Cosmetics, skincare and beauty essentials at Kenrish Collection, Nakuru.'),
    '/services': ('Salon Services', 'Salon services and prices at Kenrish Collection, Nakuru.'),
    '/gallery': ('Gallery', 'Photos from Kenrish Collection, Nakuru.'),
    '/offers': ('Current Offers', 'Current deals on beauty products, clothes and handbags at Kenrish Collection.'),
    '/about': ('About Us', 'Kenrish Collection is a beauty salon and fashion boutique in Shabaab, Nakuru, Kenya.'),
    '/reservation': ('Book an Appointment', 'Pick a day and time for your salon visit at Kenrish Collection, Nakuru.'),
    '/privacy-policy': ('Privacy Policy', 'How Kenrish Collection handles your personal information.'),
    '/terms-of-service': ('Terms of Service', 'Terms for shopping and booking with Kenrish Collection.'),
}

# Pages for signed-in users or staff: never indexed.
PRIVATE_PREFIXES = ('/admin', '/profile', '/cart', '/wishlist', '/orders', '/change-password',
                    '/reset-password', '/forgot-password', '/login', '/signup')

DETAIL_ROUTES = {
    'products': (Product, 'Beauty Products'),
    'handbags': (Handbag, 'Handbags'),
    'clothes': (Clothes, 'Clothing'),
}
DETAIL_RE = re.compile(r'^/(products|handbags|clothes)/(\d+)/?$')


def site_url(path=''):
    return settings.SITE_URL.rstrip('/') + path


def _absolute(url):
    return url if url.startswith(('http://', 'https://')) else site_url(url)


def _shorten(text, limit=160):
    text = ' '.join((text or '').split())
    return text if len(text) <= limit else text[:limit - 1].rsplit(' ', 1)[0] + '…'


def _price(item):
    low = f'KSh {item.price:,.0f}'
    high = getattr(item, 'max_price', None)
    return f'{low} to KSh {high:,.0f}' if high and high > item.price else low


def page_meta(path):
    """(status, meta dict) for a SPA path. Meta keys: title, description, image, canonical, noindex."""
    path = '/' + path.lstrip('/')
    norm = path.rstrip('/') or '/'
    meta = {'title': DEFAULT_TITLE, 'description': DEFAULT_DESCRIPTION, 'image': None,
            'canonical': site_url(norm if norm != '/' else '/'), 'noindex': False}

    if norm.startswith(PRIVATE_PREFIXES):
        meta['noindex'] = True
        return 200, meta

    if norm in STATIC_PAGES:
        title, description = STATIC_PAGES[norm]
        if title:
            meta['title'] = f'{title} | {SITE_NAME}'
        meta['description'] = description
        return 200, meta

    match = DETAIL_RE.match(path)
    if match:
        model, section = DETAIL_ROUTES[match[1]]
        item = model.objects.filter(pk=int(match[2])).first()
        # Unpublished (staged) items are hidden from customers, like the API does.
        if item is None or not item.is_published:
            meta.update(title=f'Not found | {SITE_NAME}', noindex=True)
            return 404, meta
        price = _price(item)
        meta['title'] = f'{item.name} | {section} | {SITE_NAME}'
        meta['description'] = _shorten(f'{price}. {item.description}' if item.description else
                                       f'{item.name}, {price}, at {SITE_NAME}, Nakuru.')
        if item.image:
            try:
                meta['image'] = _absolute(item.image.url)
            except Exception:  # noqa: BLE001 - a storage hiccup must not break the page
                meta['image'] = None
        return 200, meta

    # Unknown path: the SPA shows its own "not found" page.
    meta['noindex'] = True
    return 404, meta


def _set(html, pattern, replacement):
    new, count = re.subn(pattern, lambda _m: replacement, html, count=1, flags=re.S)
    return new if count else html


def apply_meta(html, meta):
    """Rewrite the head tags of index.html to `meta` (all values HTML-escaped)."""
    title = escape(meta['title'])
    description = escape(meta['description'])
    canonical = escape(meta['canonical'])
    html = _set(html, r'<title>.*?</title>', f'<title>{title}</title>')
    html = _set(html, r'<meta name="description" content="[^"]*"\s*/?>', f'<meta name="description" content="{description}" />')
    html = _set(html, r'<link rel="canonical" href="[^"]*"\s*/?>', f'<link rel="canonical" href="{canonical}" />')
    html = _set(html, r'<meta property="og:url" content="[^"]*"\s*/?>', f'<meta property="og:url" content="{canonical}" />')
    for prefix, attr in (('og', 'property'), ('twitter', 'name')):
        html = _set(html, rf'<meta {attr}="{prefix}:title" content="[^"]*"\s*/?>', f'<meta {attr}="{prefix}:title" content="{title}" />')
        html = _set(html, rf'<meta {attr}="{prefix}:description" content="[^"]*"\s*/?>', f'<meta {attr}="{prefix}:description" content="{description}" />')
        if meta.get('image'):
            image = escape(meta['image'])
            html = _set(html, rf'<meta {attr}="{prefix}:image" content="[^"]*"\s*/?>', f'<meta {attr}="{prefix}:image" content="{image}" />')
    if meta.get('noindex'):
        html = html.replace('</head>', '    <meta name="robots" content="noindex" />\n  </head>', 1)
    return html


def render_spa_index(request, index_html):
    status, meta = page_meta(request.path)
    return HttpResponse(apply_meta(index_html, meta), status=status, content_type='text/html; charset=utf-8')


def sitemap_xml(request):
    rows = [(site_url(path if path != '/' else '/'), None) for path in STATIC_PAGES
            if path not in ('/products', '/services', '/gallery', '/reservation')]  # duplicates of /beauty/*
    for kind, (model, _section) in DETAIL_ROUTES.items():
        for pk, updated in model.objects.filter(is_published=True).order_by('pk').values_list('pk', 'updated_at'):
            rows.append((site_url(f'/{kind}/{pk}'), updated))
    body = ['<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for loc, updated in rows:
        lastmod = f'<lastmod>{updated.date().isoformat()}</lastmod>' if updated else ''
        body.append(f'  <url><loc>{xml_escape(loc)}</loc>{lastmod}</url>')
    body.append('</urlset>')
    return HttpResponse('\n'.join(body) + '\n', content_type='application/xml')

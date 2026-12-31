#!/usr/bin/env python3
"""#6 Probe a running site for missing security headers, weak cookies/TLS, CORS misconfig and exposed files.

    python security/live_site_security_probe.py                          # https://kenrishcollection.com
    python security/live_site_security_probe.py --url http://localhost:8000

Note: the React catch-all returns 200 + index.html for unknown paths, so exposed-file checks
look for real file signatures instead of status codes.
"""
import argparse
import http.client
import re
import socket
import ssl
import sys
import time
from urllib.parse import urlparse

from _common import banner

UA = {"User-Agent": "kenrish-security-check/1.0"}
EXPOSED = {  # path -> (signature regex on body, description)
    "/.env": (r"SECRET_KEY\s*=|DB_PASSWORD\s*=|API_KEY\s*=", ".env file"),
    "/.git/config": (r"\[core\]", "git repository"),
    "/db.sqlite3": (r"^SQLite format 3", "SQLite database"),
    "/data_backup.json": (r'^\s*[\[{]\s*"?(model|\{)', "data backup"),
    "/local_backup.sql": (r"PostgreSQL database dump|INSERT INTO|CREATE TABLE", "SQL backup"),
    "/server.log": (r"Traceback|INFO|WARNING|\d{4}-\d\d-\d\d", "server log"),
    "/scp.txt": (r"scp |ssh |@", "scp notes"),
    "/requirements.txt": (r"^Django[=<>~]", "requirements file"),
    "/manage.py": (r"django", "manage.py"),
    "/kenrish/settings.py": (r"SECRET_KEY|INSTALLED_APPS", "Django settings"),
}


class Checker:
    def __init__(self, url):
        u = urlparse(url)
        self.tls = u.scheme == "https"
        self.host = u.hostname
        self.port = u.port or (443 if self.tls else 80)
        self.findings = []

    def conn(self):
        if self.tls:
            return http.client.HTTPSConnection(self.host, self.port, timeout=15)
        return http.client.HTTPConnection(self.host, self.port, timeout=15)

    def get(self, path, headers=None, method="GET", conn=None):
        c = conn or self.conn()
        c.request(method, path, headers={**UA, **(headers or {})})
        r = c.getresponse()
        body = r.read(200_000).decode("utf-8", "replace")
        return r, body

    def add(self, sev, msg, fix):
        self.findings.append((sev, msg, fix))

    # ---- checks -------------------------------------------------------
    def headers(self):
        r, _ = self.get("/")
        h = {k.lower(): v for k, v in r.getheaders()}
        if self.tls:
            m = re.search(r"max-age=(\d+)", h.get("strict-transport-security", ""))
            if not m:
                self.add("HIGH", "No Strict-Transport-Security header", "Set SECURE_HSTS_SECONDS (and keep it behind HTTPS).")
            elif int(m.group(1)) < 15768000:
                self.add("MEDIUM", f"HSTS max-age too short ({m.group(1)}s)", "Use at least 15768000 (6 months); 31536000 recommended.")
        if h.get("x-content-type-options", "").lower() != "nosniff":
            self.add("MEDIUM", "Missing X-Content-Type-Options: nosniff", "SECURE_CONTENT_TYPE_NOSNIFF = True.")
        csp = h.get("content-security-policy", "")
        if "x-frame-options" not in h and "frame-ancestors" not in csp:
            self.add("MEDIUM", "No clickjacking protection (X-Frame-Options / frame-ancestors)", "X_FRAME_OPTIONS = 'DENY'.")
        if not csp:
            self.add("MEDIUM", "No Content-Security-Policy", "Add CSP (django-csp) - start with report-only; the SPA needs script/style allowances.")
        elif "unsafe-inline" in csp and "script-src" in csp:
            self.add("LOW", "CSP allows 'unsafe-inline' scripts", "Use nonces/hashes for inline scripts.")
        if "referrer-policy" not in h:
            self.add("LOW", "No Referrer-Policy", "SECURE_REFERRER_POLICY = 'strict-origin-when-cross-origin'.")
        if "permissions-policy" not in h:
            self.add("LOW", "No Permissions-Policy", "Add a Permissions-Policy header disabling unused features (camera, geolocation...).")
        for leak in ("x-powered-by", "x-aspnet-version"):
            if leak in h:
                self.add("LOW", f"Header discloses technology: {leak}: {h[leak]}", "Strip it at the proxy.")
        if re.search(r"\d", h.get("server", "")):
            self.add("LOW", f"Server header discloses version: {h['server']}", "Remove version info.")

    def cookies(self):
        seen = {}
        for path in ("/", "/admin/login/", "/api/auth/login/"):
            try:
                r, _ = self.get(path)
            except OSError:
                continue
            for k, v in r.getheaders():
                if k.lower() == "set-cookie":
                    seen[v.split("=", 1)[0]] = v.lower()
        for name, c in seen.items():
            if self.tls and "secure" not in c:
                self.add("HIGH", f"Cookie '{name}' lacks Secure flag", "SESSION_COOKIE_SECURE / CSRF_COOKIE_SECURE = True.")
            if "httponly" not in c and "csrf" not in name.lower():
                self.add("MEDIUM", f"Cookie '{name}' lacks HttpOnly", "Set HttpOnly on session/auth cookies.")
            if "samesite" not in c:
                self.add("LOW", f"Cookie '{name}' lacks SameSite", "SESSION_COOKIE_SAMESITE = 'Lax'.")

    def tls_check(self):
        if not self.tls:
            return
        ctx = ssl.create_default_context()
        with socket.create_connection((self.host, self.port), timeout=15) as s, ctx.wrap_socket(s, server_hostname=self.host) as t:
            ver, cert = t.version(), t.getpeercert()
        if ver in ("TLSv1", "TLSv1.1", "SSLv3"):
            self.add("HIGH", f"Weak TLS version negotiated: {ver}", "Require TLS 1.2+.")
        days = (ssl.cert_time_to_seconds(cert["notAfter"]) - time.time()) / 86400
        if days < 14:
            self.add("HIGH" if days < 3 else "MEDIUM", f"TLS certificate expires in {days:.0f} days", "Renew/check auto-renewal.")
        print(f"TLS: {ver}, certificate valid for {days:.0f} more days")

    def http_redirect(self):
        if not self.tls:
            return
        try:
            c = http.client.HTTPConnection(self.host, 80, timeout=10)
            r, _ = self.get("/", conn=c)
        except OSError:
            return
        loc = r.getheader("Location", "")
        if not (300 <= r.status < 400 and loc.startswith("https://")):
            self.add("HIGH", f"Plain HTTP not redirected to HTTPS (status {r.status})", "SECURE_SSL_REDIRECT = True / force HTTPS at the LB.")

    def exposed(self):
        for path, (sig, desc) in EXPOSED.items():
            try:
                r, body = self.get(path)
            except OSError:
                continue
            if r.status == 200 and re.search(sig, body[:5000], re.M | re.I) and "<html" not in body[:300].lower():
                self.add("CRITICAL", f"{desc} publicly readable at {path}", f"Remove from the image/static dirs, add to .dockerignore, rotate any secrets in it.")

    def debug_and_admin(self):
        r, body = self.get("/api/this-route-does-not-exist-xyz/")
        if "You're seeing this error because you have" in body or "DEBUG = True" in body:
            self.add("CRITICAL", "Django DEBUG page exposed (DEBUG=True)", "Set DEBUG = False in production.")
        r, _ = self.get("/admin/login/")
        if r.status == 200:
            self.add("LOW", "Django admin login reachable at /admin/ (default path)", "Consider moving it or restricting by IP / IAP / 2FA.")

    def cors(self):
        r, _ = self.get("/api/", headers={"Origin": "https://evil.example"})
        acao = r.getheader("Access-Control-Allow-Origin", "")
        cred = r.getheader("Access-Control-Allow-Credentials", "").lower() == "true"
        if acao == "https://evil.example" and cred:
            self.add("CRITICAL", "CORS reflects arbitrary Origin WITH credentials", "Use an explicit CORS_ALLOWED_ORIGINS list.")
        elif acao == "*":
            self.add("MEDIUM", "CORS allows any origin (*)", "Restrict to your own origins unless the API is truly public.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="https://kenrishcollection.com")
    a = ap.parse_args()
    c = Checker(a.url)
    banner(f"LIVE SECURITY CHECK: {a.url}")
    errors = 0
    for step in (c.tls_check, c.headers, c.cookies, c.exposed, c.debug_and_admin, c.cors):
        try:
            step()
        except (OSError, http.client.HTTPException, ssl.SSLError) as e:
            errors += 1
            print(f"(could not run {step.__name__}: {e})")
    if not errors:
        c.http_redirect()  # own error handling: port 80 may legitimately be closed
    order = ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
    blocking = 0
    if errors:
        print(f"\n[live_site_security_probe] ERROR - {errors} check(s) could not run, so this is NOT a pass.")
        sys.exit(2)
    for sev, msg, fix in sorted(c.findings, key=lambda f: order.index(f[0])):
        blocking += sev in ("CRITICAL", "HIGH")
        print(f"[{sev}] {msg}\n    FIX: {fix}")
    if not c.findings:
        print("No findings.")
    print("\n[live_site_security_probe] " + ("FAIL" if blocking else "PASS"))
    sys.exit(1 if blocking else 0)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""#1 Run `manage.py check --deploy` with production-like settings and explain each warning."""
import os
import secrets
import sys

from _common import banner, finish, run

HINTS = {
    "security.W004": "Set SECURE_HSTS_SECONDS.",
    "security.W008": "Set SECURE_SSL_REDIRECT = True (keep SECURE_PROXY_SSL_HEADER for Cloud Run).",
    "security.W009": "SECRET_KEY is weak/short. Use a 50+ char random value from Secret Manager.",
    "security.W012": "Set SESSION_COOKIE_SECURE = True.",
    "security.W016": "Set CSRF_COOKIE_SECURE = True.",
    "security.W018": "DEBUG must be False in production.",
    "security.W020": "Set ALLOWED_HOSTS to your real domains only.",
    "security.W021": "Set SECURE_HSTS_PRELOAD = True (only once HTTPS works on all subdomains).",
}


def main():
    env = dict(os.environ)
    # settings.py gates its secure-cookie / SSL-redirect settings on DB_HOST being set
    # (_IS_PRODUCTION). Set dummies so those are active. `check --deploy` opens no DB connection.
    env["SECRET_KEY"] = env.get("SECRET_KEY") or secrets.token_urlsafe(60)
    env["DB_HOST"] = env.get("DB_HOST") or "check.invalid"
    for k in ("DB_NAME", "DB_USER", "DB_PASSWORD"):
        env.setdefault(k, "x")
    env.setdefault("DB_PORT", "5432")

    p = run([sys.executable, "manage.py", "check", "--deploy", "--fail-level", "WARNING"], env=env)
    out = (p.stdout + p.stderr).strip()
    banner("django check --deploy")
    if p.returncode == 0:
        print("No issues.")
        finish(False, "django_deploy_settings_check")
    print(out)
    banner("WHAT TO FIX")
    seen = False
    for code, hint in HINTS.items():
        if code in out:
            print(f"{code}: {hint}")
            seen = True
    if not seen:
        print("See the messages above; each includes its own remediation.")
    if "ModuleNotFoundError" in out or "ImproperlyConfigured" in out:
        print("\n(The check could not run - activate the venv / install requirements first.)")
    finish(True, "django_deploy_settings_check")


if __name__ == "__main__":
    main()

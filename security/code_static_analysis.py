#!/usr/bin/env python3
"""#5 Static analysis: bandit (Python) + semgrep (Django/React/OWASP rules). Uses Docker if not installed."""
import json
import sys

from _common import REPO_ROOT, banner, finish, have, require_docker, run

PY_DIRS = ["app1", "api", "chatbot", "kenrish"]
BANDIT_EXCLUDE = "*/tests.py,*/tests/*,*/migrations/*,*/venv/*,*/node_modules/*"
SEMGREP_RULES = ["p/python", "p/django", "p/react", "p/typescript", "p/owasp-top-ten"]
SEMGREP_EXCLUDES = ["node_modules", "venv", ".venv", "staticfiles", "media", "dist", ".git", "migrations",
                    "Modern Cosmetics Shop Design", "design-exports"]


def bandit():
    banner("BANDIT (Python, medium+ severity)")
    args = ["-r", *PY_DIRS, "-ll", "-f", "json", "-x", BANDIT_EXCLUDE]
    if have("bandit"):
        p = run(["bandit", *args])
    else:
        require_docker("bandit isn't installed locally")
        p = run(["docker", "run", "--rm", "-v", f"{REPO_ROOT}:/src:ro", "-w", "/src", "python:3.12-slim", "sh", "-c",
                 "pip install -q bandit >/dev/null 2>&1 && bandit " + " ".join(
                     a if a != BANDIT_EXCLUDE else f"'{a}'" for a in args)])
    try:
        results = json.loads(p.stdout)["results"]
    except (json.JSONDecodeError, KeyError):
        print("bandit failed:\n" + (p.stderr or p.stdout)[-800:])
        return 1
    blocking = 0
    for r in sorted(results, key=lambda r: r["issue_severity"] != "HIGH"):
        sev = r["issue_severity"]
        blocking += sev == "HIGH"
        print(f"[{sev}] {r['filename'].replace(chr(92), '/').lstrip('./')}:{r['line_number']}  "
              f"{r['test_id']} {r['issue_text']}\n    MORE: {r.get('more_info', '')}")
    if not results:
        print("No medium+ findings.")
    return blocking


def semgrep():
    banner("SEMGREP (Django / React / OWASP rules)")
    args = ["scan", "--json", "--quiet", "--metrics", "off", "--disable-version-check"]
    for r in SEMGREP_RULES:
        args += ["--config", r]
    for e in SEMGREP_EXCLUDES:
        args += ["--exclude", e]
    if have("semgrep") and sys.platform != "win32":
        p = run(["semgrep", *args, "."])
    else:
        require_docker("semgrep isn't usable locally")
        p = run(["docker", "run", "--rm", "-v", f"{REPO_ROOT}:/src:ro", "-w", "/src", "semgrep/semgrep",
                 "semgrep", *args, "/src"])
    try:
        results = json.loads(p.stdout)["results"]
    except (json.JSONDecodeError, KeyError):
        print("semgrep failed (needs network for rule packs):\n" + (p.stderr or p.stdout)[-800:])
        return 1
    blocking = 0
    for r in sorted(results, key=lambda r: r["extra"]["severity"] != "ERROR"):
        sev = r["extra"]["severity"]
        blocking += sev == "ERROR"
        rule = r["check_id"].split(".")[-1]
        path = r["path"].removeprefix("/src/")
        print(f"[{sev}] {path}:{r['start']['line']}  {rule}\n    {r['extra']['message'].strip().splitlines()[0][:200]}")
    if not results:
        print("No findings.")
    return blocking


if __name__ == "__main__":
    finish(bandit() + semgrep(), "code_static_analysis")

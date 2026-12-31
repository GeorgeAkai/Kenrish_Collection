#!/usr/bin/env python3
"""#3 Find leaked secrets (gitleaks, incl. git history) and sensitive files tracked by git."""
import json
import re
import tempfile
from pathlib import Path

from _common import REPO_ROOT, banner, finish, have, require_docker, run

SENSITIVE = re.compile(
    r"(^|/)(\.env(\..*)?|.*\.(sql|sqlite3?|pem|key|p12|pfx|log|backup|bak)|scp\.txt|data_backup\.json|"
    r"db\.sqlite3|id_rsa.*|.*credentials.*\.json)$", re.I)
ALLOWED = {".env.example"}


def tracked_sensitive():
    banner("SENSITIVE FILES TRACKED BY GIT")
    files = [f for f in run(["git", "ls-files"]).stdout.splitlines()
             if SENSITIVE.search(f) and Path(f).name not in ALLOWED]
    for f in files:
        print(f"[HIGH] {f}\n    FIX: `git rm --cached {f}`, add it to .gitignore, and rotate anything secret in it. "
              f"It stays in history until purged (git filter-repo).")
    if not files:
        print("None.")
    return len(files)


def gitleaks():
    banner("GITLEAKS (working tree + full git history)")
    with tempfile.TemporaryDirectory() as tmp:
        report = Path(tmp) / "gl.json"
        if have("gitleaks"):
            p = run(["gitleaks", "detect", "--source", str(REPO_ROOT), "--report-format", "json",
                     "--report-path", str(report), "--redact", "--no-banner"])
        else:
            require_docker("gitleaks isn't installed locally")
            p = run(["docker", "run", "--rm", "-v", f"{REPO_ROOT}:/src:ro", "-v", f"{tmp}:/out",
                     "zricethezav/gitleaks:latest", "detect", "--source", "/src", "--report-format", "json",
                     "--report-path", "/out/gl.json", "--redact", "--no-banner"])
        if not report.exists():
            print("gitleaks did not produce a report:\n" + (p.stderr or p.stdout)[-800:])
            return 1
        leaks = json.loads(report.read_text(encoding="utf-8") or "[]")
    by_rule = {}
    for leak in leaks:
        by_rule.setdefault((leak["RuleID"], leak["File"]), []).append(leak.get("Commit", "")[:7] or "worktree")
    for (rule, f), commits in sorted(by_rule.items()):
        print(f"[HIGH] {rule} in {f}  ({len(commits)} hit(s); commits: {', '.join(sorted(set(commits))[:3])})")
    if leaks:
        print("\nFIX: rotate every credential listed (removing it from the file is NOT enough - it is in git "
              "history),\n     then move it to env vars / Secret Manager. Values are redacted in this output.")
    else:
        print("No leaked secrets found.")
    return len(by_rule)


if __name__ == "__main__":
    finish(tracked_sensitive() + gitleaks(), "leaked_secrets_scan")

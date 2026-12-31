#!/usr/bin/env python3
"""#2 Audit Python (pip-audit) and npm dependencies for known vulnerabilities, with upgrade targets."""
import json
import sys

from _common import REPO_ROOT, banner, finish, have, run

NPM_SEV = ["critical", "high", "moderate", "low", "info"]


def pip_audit():
    banner("PYTHON: pip-audit -r requirements-prod.txt")
    cmd = ["pip-audit"] if have("pip-audit") else [sys.executable, "-m", "pip_audit"]
    p = run([*cmd, "-r", "requirements-prod.txt", "-f", "json", "--progress-spinner", "off"])
    try:
        data = json.loads(p.stdout)
    except json.JSONDecodeError:
        print("pip-audit failed (try `pip install pip-audit`):\n" + (p.stderr or p.stdout)[-800:])
        return 1
    n = 0
    for dep in data.get("dependencies", []):
        for v in dep.get("vulns", []):
            n += 1
            fixes = v.get("fix_versions") or []
            print(f"{dep['name']} {dep['version']}  {v['id']}  ->  fix: {', '.join(fixes) or 'no fix available'}")
            if fixes:
                print(f"    FIX: requirements-prod.txt -> {dep['name']}>={fixes[-1]}")
    print("No known vulnerabilities." if not n else f"\n{n} vulnerable dependency finding(s).")
    return n


def npm_audit(folder):
    rel = folder.relative_to(REPO_ROOT).as_posix()
    banner(f"NODE: npm audit --omit=dev in {rel if rel != '.' else 'repo root'}")
    if not (folder / "package-lock.json").exists():
        print("No package-lock.json - skipped.")
        return 0
    if not have("npm"):
        print("npm not found - skipped.")
        return 0
    p = run(["npm", "audit", "--omit=dev", "--json"], cwd=folder)
    try:
        data = json.loads(p.stdout)
    except json.JSONDecodeError:
        print("npm audit failed:\n" + (p.stderr or p.stdout)[-800:])
        return 1
    vulns = data.get("vulnerabilities", {})
    blocking = 0
    for name, v in sorted(vulns.items(), key=lambda kv: NPM_SEV.index(kv[1]["severity"])):
        fix = v.get("fixAvailable")
        if isinstance(fix, dict):
            how = f"upgrade {fix['name']} to {fix['version']}" + (" (BREAKING)" if fix.get("isSemVerMajor") else "")
        else:
            how = "npm audit fix" if fix else "no fix available"
        print(f"[{v['severity'].upper()}] {name} {v.get('range', '')}  ->  {how}")
        if v["severity"] in ("critical", "high"):
            blocking += 1
    if not vulns:
        print("No known vulnerabilities.")
    return blocking


def main():
    blocking = pip_audit()
    blocking += npm_audit(REPO_ROOT / "frontend")
    if (REPO_ROOT / "package-lock.json").exists():
        blocking += npm_audit(REPO_ROOT)
    finish(blocking, "dependency_vuln_audit")


if __name__ == "__main__":
    main()

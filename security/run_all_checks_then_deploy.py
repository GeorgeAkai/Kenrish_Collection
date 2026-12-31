#!/usr/bin/env python3
"""#7 Run all security checks in order; if everything passes, offer to run deploy_to_cloud_run.sh.

    python security/run_all_checks_then_deploy.py                 # full run (builds an image, so it is slow)
    python security/run_all_checks_then_deploy.py --fast          # scan the newest existing image instead of building
    python security/run_all_checks_then_deploy.py --skip sast --skip drift
    python security/run_all_checks_then_deploy.py --live          # also probe the live site's headers/cookies/exposed files
    python security/run_all_checks_then_deploy.py --no-deploy     # checks only, never offer to deploy

Exit code is 1 if any check fails or cannot run.
"""
import argparse
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fast", action="store_true", help="Pass --no-build to docker_image_build_and_scan.py")
    ap.add_argument("--skip", action="append", default=[], help="Step name to skip (repeatable)")
    ap.add_argument("--live", action="store_true", help="Include live_headers_check")
    ap.add_argument("--url", help="URL for live_headers_check")
    ap.add_argument("--no-deploy", action="store_true")
    a = ap.parse_args()

    steps = [
        ("django", ["django_deploy_settings_check.py"]),
        ("deps", ["dependency_vuln_audit.py"]),
        ("secrets", ["leaked_secrets_scan.py"]),
        ("sast", ["code_static_analysis.py"]),
        ("drift", ["cloudrun_secrets_drift_check.py"]),
        ("image", ["docker_image_build_and_scan.py", *(["--no-build"] if a.fast else [])]),
    ]
    if a.live:
        steps.append(("live", ["live_site_security_probe.py", *(["--url", a.url] if a.url else [])]))

    results = []
    for name, cmd in steps:
        if name in a.skip:
            results.append((name, "SKIPPED", 0))
            continue
        print("\n" + "#" * 70 + f"\n# STEP: {name}\n" + "#" * 70, flush=True)
        t = time.time()
        rc = subprocess.run([sys.executable, str(HERE / cmd[0]), *cmd[1:]]).returncode
        results.append((name, "PASS" if rc == 0 else ("ERROR (could not run)" if rc == 2 else "FAIL"), time.time() - t))

    print("\n" + "=" * 70 + "\nPRE-DEPLOY SUMMARY\n" + "=" * 70)
    for name, status, secs in results:
        print(f"  {name:<10} {status:<24} {secs:6.0f}s")
    bad = [n for n, s, _ in results if s not in ("PASS", "SKIPPED")]
    if bad:
        print(f"\nNOT SAFE TO DEPLOY - fix: {', '.join(bad)} (rerun a single step to iterate quickly).")
        sys.exit(1)
    print("\nAll checks passed" + (f" (skipped: {', '.join(a.skip)})" if a.skip else "") + ".")
    if not a.no_deploy and input("Run deploy_to_cloud_run.sh now? [y/N] ").strip().lower() == "y":
        sys.exit(subprocess.run(["bash", str(HERE / "deploy_to_cloud_run.sh")]).returncode)


if __name__ == "__main__":
    main()

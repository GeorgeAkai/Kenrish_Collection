#!/usr/bin/env python3
"""#4 Compare Cloud Run env/secrets with local .env by hash, never printing values.

Catches the failure mode from past outages: a credential in Cloud Run that differs from (or is
corrupted relative to) the known-good local value - stray whitespace/newline, wrapping quotes, wrong length.

    python security/cloudrun_secrets_drift_check.py [--service kenrish-collection] [--strict]

Blocking: required key missing in Cloud Run, or a Cloud Run value with whitespace/quote corruption.
DRIFT (value differs from local .env) is a warning unless --strict, since local dev values legitimately differ.
Exit 2 = could not query gcloud.
"""
import argparse
import hashlib
import json
import sys

from _common import REPO_ROOT, banner, have, run

PROJECT = "main-beanbag-500301-t2"
REGION = "us-central1"
REQUIRED = ["SECRET_KEY", "DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD", "DB_PORT",
            "OPENROUTER_API_KEY", "S3_ENDPOINT_URL", "S3_ACCESS_KEY", "SECRET_ACCESS_KEY"]
LOCAL_ONLY_PREFIXES = ("VITE_", "KENRISH_", "ONTO_", "RENDER_", "DJANGO_DEBUG")


def h(v):
    return hashlib.sha256(v.encode()).hexdigest()[:6]


def parse_env(path):
    out = {}
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "'\"":
            v = v[1:-1]
        out[k.strip()] = v
    return out


def gcloud(args):
    p = run(["gcloud", *args, f"--project={PROJECT}"])
    if p.returncode != 0:
        print("gcloud failed (run `gcloud auth login` if auth expired):\n" + p.stderr.strip()[-500:])
        sys.exit(2)
    return p.stdout


def cloud_env(service):
    svc = json.loads(gcloud(["run", "services", "describe", service, f"--region={REGION}", "--format=json"]))
    env = {}
    for c in svc["spec"]["template"]["spec"]["containers"]:
        for e in c.get("env", []):
            if "value" in e:
                env[e["name"]] = (e["value"], "env")
            else:
                ref = e["valueFrom"]["secretKeyRef"]
                val = gcloud(["secrets", "versions", "access", ref.get("key", "latest"), f"--secret={ref['name']}"])
                env[e["name"]] = (val, f"secret:{ref['name']}@{ref.get('key', 'latest')}")
    return env


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--service", default="kenrish-collection")
    ap.add_argument("--env-file", default=str(REPO_ROOT / ".env"))
    ap.add_argument("--strict", action="store_true", help="Treat DRIFT as blocking")
    a = ap.parse_args()
    if not have("gcloud"):
        print("gcloud not found on PATH.")
        sys.exit(2)

    from pathlib import Path
    local = parse_env(Path(a.env_file))
    cloud = cloud_env(a.service)
    blocking = drift = 0

    banner(f"CLOUD RUN '{a.service}' vs {a.env_file}  (hash = sha256 prefix, values never printed)")
    for k in sorted(set(local) | set(cloud)):
        if k in cloud:
            cv, src = cloud[k]
            bad = []
            if cv != cv.strip():
                bad.append("leading/trailing whitespace or newline")
            if len(cv) >= 2 and cv[0] == cv[-1] and cv[0] in "'\"":
                bad.append("wrapped in quotes")
            if bad:
                blocking += 1
                print(f"[CORRUPT] {k} ({src}): {', '.join(bad)}  len={len(cv)}\n"
                      f"    FIX: re-set it cleanly, e.g. `printf %s \"$VALUE\" | gcloud secrets versions add ... --data-file=-`")
                continue
        if k in cloud and k in local:
            cv, src = cloud[k]
            if cv == local[k]:
                print(f"[ok]      {k}  {h(cv)} ({src})")
            else:
                drift += 1
                print(f"[DRIFT]   {k}  cloud {h(cv)} len={len(cv)}  vs  local {h(local[k])} len={len(local[k])}  ({src})")
        elif k in local:
            if k in REQUIRED:
                blocking += 1
                print(f"[MISSING] {k}: required but not set on Cloud Run.")
            elif not k.startswith(LOCAL_ONLY_PREFIXES):
                print(f"[local]   {k}: only in local .env")
        else:
            print(f"[cloud]   {k}: only on Cloud Run ({cloud[k][1]})")

    print(f"\n{drift} drifted value(s) (warnings{', BLOCKING' if a.strict else ''}); {blocking} blocking issue(s).")
    if drift and not a.strict:
        print("DRIFT is expected for values that differ by environment (e.g. DB_HOST). Verify any that should match.")
    bad = blocking + (drift if a.strict else 0)
    print("\n[cloudrun_secrets_drift_check] " + ("FAIL" if bad else "PASS"))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()

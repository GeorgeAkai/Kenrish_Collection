#!/usr/bin/env python3
"""Build a fresh local Docker image, scan it with Trivy, and print what to fix.

Usage:
    python docker_image_build_and_scan.py                    # build ./Dockerfile as kenrish-scan:<timestamp>, then scan it
    python docker_image_build_and_scan.py --no-cache         # build without layer cache (picks up new base/apk/pip fixes)
    python docker_image_build_and_scan.py --no-build         # skip the build; scan newest local image matching --filter
    python docker_image_build_and_scan.py --image repo:tag   # scan a specific existing image (no build)
    python docker_image_build_and_scan.py --severity HIGH,CRITICAL --json report.json

Uses a local `trivy` binary if present, otherwise runs aquasec/trivy in Docker.
Exit code: 1 if any fixable HIGH/CRITICAL finding exists, else 0 (handy for CI).
"""
import argparse
import time
import json
import shutil
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

SEV_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"]
TRIVY_IMAGE = "aquasec/trivy:latest"
REPO_ROOT = Path(__file__).resolve().parent.parent


def run(cmd, check=True):
    p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and p.returncode != 0:
        sys.exit(f"Command failed: {' '.join(cmd)}\n{p.stderr.strip()}")
    return p


def find_latest_image(name_filter):
    out = run(["docker", "image", "ls", "--no-trunc", "--format", "{{.ID}}|{{.Repository}}:{{.Tag}}"]).stdout
    best = None
    for line in out.splitlines():
        image_id, ref = line.split("|", 1)
        if ref.startswith("<none>") or (name_filter and name_filter.lower() not in ref.lower()):
            continue
        created = run(["docker", "image", "inspect", "-f", "{{.Created}}", image_id]).stdout.strip()
        if best is None or created > best[0]:
            best = (created, ref, image_id)
    if not best:
        sys.exit(f"No local image found matching '{name_filter}'. Build one or pass --image.")
    return best[1], best[0]


def build_image():
    ref = f"kenrish-scan:{time.strftime('%Y%m%d-%H%M%S')}"
    cmd = ["docker", "build", "--pull", "-t", ref]
    if BUILD_NO_CACHE:
        cmd.append("--no-cache")
    print("\n*** HEADS UP: this will take a long time (often 10+ minutes on a first run). ***")
    print("    Step 1/2: building the image (React build + compiling psycopg2).")
    print("    Step 2/2: scanning (first run also downloads Trivy and its vuln database).")
    print("    Please don't close this window.\n")
    print(f"Building {ref} from {REPO_ROOT} ...")
    # Stream build output so a long build isn't silent.
    if subprocess.run(cmd + [str(REPO_ROOT)]).returncode != 0:
        sys.exit("docker build failed.")
    created = run(["docker", "image", "inspect", "-f", "{{.Created}}", ref]).stdout.strip()
    return ref, created


BUILD_NO_CACHE = False


def trivy_cmd(mounts, args):
    """Build a trivy invocation: native binary if available, else docker."""
    if shutil.which("trivy"):
        return ["trivy", *args]
    cmd = ["docker", "run", "--rm", "-v", "trivy-cache:/root/.cache/"]
    for host, guest, ro in mounts:
        cmd += ["-v", f"{host}:{guest}{':ro' if ro else ''}"]
    return cmd + [TRIVY_IMAGE, *args]


def trivy_scan(kind, target, out_file, severity, workdir):
    """kind = 'image' or 'config'. Paths are rewritten for the docker fallback."""
    native = shutil.which("trivy") is not None
    mounts = [(str(workdir), "/out", False)]
    if kind == "image":
        mounts.append(("/var/run/docker.sock", "/var/run/docker.sock", False))
        args = ["image", "--scanners", "vuln,secret,misconfig", "--image-src", "docker"]
        tgt = target
    else:
        mounts.append((str(target), "/src", True))
        args = ["config"]
        for d in ("node_modules", "venv", ".venv", ".git", "staticfiles", "media", "dist"):
            args += ["--skip-dirs", f"**/{d}"]
        tgt = str(target) if native else "/src"
    out = str(workdir / out_file) if native else f"/out/{out_file}"
    args += ["--severity", severity, "--format", "json", "--output", out, "--quiet", tgt]
    p = run(trivy_cmd(mounts, args), check=False)
    if p.returncode != 0:
        sys.exit(f"trivy {kind} scan failed:\n{p.stderr.strip()}")
    return json.loads((workdir / out_file).read_text(encoding="utf-8"))


def inspect_config(ref):
    """Runtime-config risks Trivy's misconfig check may not phrase the way we want."""
    info = json.loads(run(["docker", "image", "inspect", ref]).stdout)[0]
    cfg = info.get("Config", {})
    findings = []
    if cfg.get("User") in ("", "0", "root", None):
        findings.append(("HIGH", "Image runs as root", "Add `USER <non-root>` as the last stage's final instruction."))
    if not cfg.get("Healthcheck"):
        findings.append(("LOW", "No HEALTHCHECK defined", "Add a HEALTHCHECK (Cloud Run ignores it, but compose/k8s use it)."))
    for env in cfg.get("Env") or []:
        k = env.split("=", 1)[0].upper()
        if any(s in k for s in ("SECRET", "PASSWORD", "TOKEN", "API_KEY", "PRIVATE_KEY")):
            findings.append(("CRITICAL", f"Secret-like ENV baked into image: {k}",
                             "Remove it from the Dockerfile; inject at runtime (Cloud Run secrets / --env-file)."))
    return findings


def fix_hint(res_type, cls, pkg, fixed):
    if not fixed:
        return "No upstream fix yet - monitor, or accept the risk if the package isn't reachable at runtime."
    if cls == "os-pkgs":
        return f"Rebuild with a refreshed base (`docker build --pull --no-cache`); ensures `{pkg}` >= {fixed}."
    if res_type in ("python-pkg", "pip", "poetry", "pipenv"):
        return f"In requirements-prod.txt set `{pkg}>={fixed}` and rebuild."
    if res_type in ("node-pkg", "npm", "yarn", "pnpm"):
        return f"Run `npm install {pkg}@{fixed.split(', ')[0]}` in frontend/ (or `npm audit fix`) and rebuild."
    return f"Upgrade `{pkg}` to >= {fixed}."


def summarize(report, severity_filter):
    by_pkg = defaultdict(lambda: {"sev": "UNKNOWN", "cves": set(), "installed": "", "fixed": set(),
                                  "target": "", "type": "", "cls": ""})
    secrets, misconf = [], []
    for r in report.get("Results") or []:
        for v in r.get("Vulnerabilities") or []:
            e = by_pkg[(r["Target"], v["PkgName"])]
            if SEV_ORDER.index(v["Severity"]) < SEV_ORDER.index(e["sev"]) or e["sev"] == "UNKNOWN":
                e["sev"] = v["Severity"]
            e["cves"].add(v["VulnerabilityID"])
            e["installed"] = v.get("InstalledVersion", "")
            if v.get("FixedVersion"):
                e["fixed"].update(x.strip() for x in v["FixedVersion"].split(","))
            e.update(target=r["Target"], type=r.get("Type", ""), cls=r.get("Class", ""))
        for s in r.get("Secrets") or []:
            secrets.append((s["Severity"], f"{r['Target']}: {s['Title']} ({s['RuleID']})"))
        for m in r.get("Misconfigurations") or []:
            if m.get("Status") == "FAIL":
                misconf.append((m["Severity"], f"{m['ID']} {m['Title']}", m.get("Resolution", "")))
    return by_pkg, secrets, misconf


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--image", help="Specific existing image ref to scan (skips build)")
    ap.add_argument("--no-build", action="store_true", help="Don't build; scan the newest local image matching --filter")
    ap.add_argument("--no-cache", action="store_true", help="Build with --no-cache")
    ap.add_argument("--filter", default="kenrish", help="With --no-build: name substring (default: kenrish; '' = any)")
    ap.add_argument("--severity", default="CRITICAL,HIGH,MEDIUM", help="Comma list (default: CRITICAL,HIGH,MEDIUM)")
    ap.add_argument("--json", help="Also write the combined raw report to this file")
    ap.add_argument("--no-config", action="store_true", help="Skip scanning Dockerfile/compose in the repo")
    a = ap.parse_args()

    if not shutil.which("docker"):
        sys.exit("docker not found on PATH.")

    global BUILD_NO_CACHE
    BUILD_NO_CACHE = a.no_cache
    if a.image:
        ref, created = a.image, "?"
    elif a.no_build:
        ref, created = find_latest_image(a.filter)
    else:
        ref, created = build_image()
    print(f"Image: {ref}   (created {created})")
    print("Scanning (first run downloads Trivy + its vuln DB; this can take a few minutes)...\n")

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        image_report = trivy_scan("image", ref, "image.json", a.severity, work)
        config_report = {} if a.no_config else trivy_scan("config", REPO_ROOT, "config.json", a.severity, work)
    if a.json:
        Path(a.json).write_text(json.dumps({"image": image_report, "config": config_report}, indent=2))

    by_pkg, secrets, misconf = summarize(image_report, a.severity)
    _, _, repo_misconf = summarize(config_report, a.severity) if config_report else ({}, [], [])
    cfg_findings = inspect_config(ref)

    blocking = 0
    print("=" * 70 + "\nVULNERABLE PACKAGES (most severe first)\n" + "=" * 70)
    rows = sorted(by_pkg.items(), key=lambda kv: (SEV_ORDER.index(kv[1]["sev"]), kv[0][1]))
    if not rows:
        print("None found at the selected severities.")
    for (_, pkg), e in rows:
        fixed = ", ".join(sorted(e["fixed"]))
        if fixed and e["sev"] in ("CRITICAL", "HIGH"):
            blocking += 1
        cves = sorted(e["cves"])
        print(f"[{e['sev']}] {pkg} {e['installed']}  ->  fix: {fixed or 'none available'}")
        print(f"    {len(cves)} CVE(s): {', '.join(cves[:4])}{' ...' if len(cves) > 4 else ''}   ({e['target']})")
        print(f"    FIX: {fix_hint(e['type'], e['cls'], pkg, fixed)}")

    def section(title, items, fmt):
        nonlocal blocking
        print("\n" + "=" * 70 + f"\n{title}\n" + "=" * 70)
        if not items:
            print("None found.")
        for it in sorted(items, key=lambda x: SEV_ORDER.index(x[0])):
            if it[0] in ("CRITICAL", "HIGH"):
                blocking += 1
            print(fmt(it))

    section("SECRETS BAKED INTO THE IMAGE", secrets,
            lambda s: f"[{s[0]}] {s[1]}\n    FIX: remove the file/value, add it to .dockerignore, and ROTATE the credential.")
    section("IMAGE CONFIG RISKS", cfg_findings, lambda f: f"[{f[0]}] {f[1]}\n    FIX: {f[2]}")
    section("IMAGE MISCONFIGURATIONS (Trivy)", misconf,
            lambda m: f"[{m[0]}] {m[1]}" + (f"\n    FIX: {m[2]}" if m[2] else ""))
    section("DOCKERFILE / COMPOSE ISSUES IN REPO", repo_misconf,
            lambda m: f"[{m[0]}] {m[1]}" + (f"\n    FIX: {m[2]}" if m[2] else ""))

    os_pkgs = sum(1 for e in by_pkg.values() if e["cls"] == "os-pkgs")
    print("\n" + "=" * 70 + "\nSUMMARY / WHAT TO DO FIRST\n" + "=" * 70)
    counts = defaultdict(int)
    for e in by_pkg.values():
        counts[e["sev"]] += 1
    print("Packages by worst severity: " + (", ".join(f"{s}={counts[s]}" for s in SEV_ORDER if counts[s]) or "none"))
    step = 1
    if secrets:
        print(f"{step}. Remove and rotate exposed secrets."); step += 1
    if any(f[0] == "CRITICAL" for f in cfg_findings):
        print(f"{step}. Remove secret-like ENV values from the image."); step += 1
    if os_pkgs:
        print(f"{step}. {os_pkgs} OS package(s) affected: rebuild with `docker build --pull --no-cache .` "
              f"(Dockerfile already runs `apk upgrade`, so a stale layer cache is the usual cause)."); step += 1
    if any(e["cls"] == "lang-pkgs" and e["fixed"] for e in by_pkg.values()):
        print(f"{step}. Bump the flagged Python/npm dependencies listed above, then rebuild."); step += 1
    if any(f[1] == "Image runs as root" for f in cfg_findings):
        print(f"{step}. Drop root (USER directive)."); step += 1
    if step == 1:
        print("Nothing actionable at these severities.")
    sys.exit(1 if blocking else 0)


if __name__ == "__main__":
    main()

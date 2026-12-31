"""Shared helpers for the security scripts."""
import shutil
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SEV_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"]


def have(tool):
    return shutil.which(tool) is not None


def run(cmd, cwd=None, env=None, check=False):
    cmd = [shutil.which(cmd[0]) or cmd[0], *cmd[1:]]  # resolves npm.cmd etc. on Windows
    p = subprocess.run(cmd, cwd=cwd or REPO_ROOT, env=env, capture_output=True,
                       text=True, encoding="utf-8", errors="replace")
    if check and p.returncode != 0:
        sys.exit(f"Command failed: {' '.join(map(str, cmd))}\n{p.stderr.strip()}")
    return p


def require_docker(reason):
    if not have("docker"):
        sys.exit(f"docker not found on PATH ({reason}).")


def banner(title):
    print("\n" + "=" * 70 + f"\n{title}\n" + "=" * 70)


def finish(blocking, name):
    print(f"\n[{name}] " + ("FAIL - blocking findings above." if blocking else "PASS"))
    sys.exit(1 if blocking else 0)

#!/usr/bin/env python3
"""
package_extension.py — Build store-ready artifacts for Zen Agentic AI.

Produces dist/ artifacts:
  - zen-agentic-ai-<version>-source.zip    (uploadable to AMO as source or web-ext build)
  - zen-agentic-ai-<version>-firefox.xpi   (web-ext build output, self-distribution)
  - zen-agentic-ai-<version>-chrome.zip    (MV3-compatible zip for Chrome Web Store
                                            developer mode / CRX packing)

Usage:
  python3 scripts/package_extension.py [--skip-lint]

Requirements: node + npx (web-ext is fetched on demand).
"""

import argparse
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEBEXT = ROOT / "webextension"
DIST = ROOT / "dist"
STORE_LISTINGS = ROOT / "store"


def run(cmd, **kwargs):
    print(f"$ {' '.join(cmd)}")
    return subprocess.run(cmd, check=True, **kwargs)


def get_version() -> str:
    manifest = json.loads((WEBEXT / "manifest.json").read_text())
    return manifest["version"]


def lint() -> bool:
    """Run web-ext lint; return True if no errors (warnings OK)."""
    print("\n=== web-ext lint ===")
    proc = subprocess.run(
        ["npx", "--yes", "web-ext@latest", "lint", "--source-dir", str(WEBEXT)],
        capture_output=True, text=True,
    )
    out = proc.stdout + proc.stderr
    # Summary line looks like: "errors          0"
    errors = 0
    for line in out.splitlines():
        if line.strip().startswith("errors"):
            try:
                errors = int(line.split()[-1])
            except (ValueError, IndexError):
                errors = 1  # unparseable -> treat as error
    if errors:
        print(out)
        print(f"ERROR: {errors} lint error(s) — fix before packaging.")
        return False
    print(f"lint clean ({errors} errors). Warnings are acceptable for submission.")
    return True


def build_firefox(version: str) -> Path | None:
    """Use web-ext build to produce an .xpi (Firefox/Zen self-distribution)."""
    print("\n=== web-ext build (firefox xpi) ===")
    artifacts = DIST / "web-ext-artifacts"
    run([
        "npx", "--yes", "web-ext@latest", "build",
        "--source-dir", str(WEBEXT),
        "--artifacts-dir", str(artifacts),
        "--overwrite-dest",
    ])
    # web-ext build emits a .zip; .xpi is the same zip format, renamed.
    built = sorted(artifacts.glob("*.zip"))
    if not built:
        print("ERROR: web-ext build produced no artifact")
        return None
    target = DIST / f"zen-agentic-ai-{version}-firefox.xpi"
    shutil.copy(built[-1], target)
    print(f"-> {target.relative_to(ROOT)}")
    return target


def build_zip(version: str, suffix: str) -> Path:
    """Zip the webextension dir (excludes package.json dev cruft? keep it — harmless)."""
    target = DIST / f"zen-agentic-ai-{version}-{suffix}.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(WEBEXT.rglob("*")):
            if path.is_dir():
                continue
            if path.name in {".DS_Store", "package-lock.json"}:
                continue
            zf.write(path, path.relative_to(WEBEXT))
    print(f"-> {target.relative_to(ROOT)} ({target.stat().st_size} bytes)")
    return target


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--skip-lint", action="store_true", help="Skip web-ext lint")
    args = ap.parse_args()

    version = get_version()
    print(f"Zen Agentic AI v{version} — packaging for store distribution")

    DIST.mkdir(exist_ok=True)

    if not args.skip_lint and not lint():
        return 1

    # 1. Firefox / Zen (signed or unsigned xpi for self-distribution)
    build_firefox(version)

    # 2. Chrome Web Store upload zip (load-unpacked / dev mode today; MV3 required for listing)
    build_zip(version, "chrome")

    # 3. Generic source zip (AMO source submission fallback / reviewers)
    build_zip(version, "source")

    print(f"\nDone. Artifacts in {DIST.relative_to(ROOT)}/")
    print("\nSubmission notes:")
    print("  - Firefox/AMO: upload the source or xpi; listing text in store/firefox-amo.md")
    print("  - Chrome Web Store: MV3 migration required before listing; see store/chrome-webstore.md")
    print("  - Edge Add-ons: same zip as Chrome (MV2 still accepted) — store/edge-addons.md")
    return 0


if __name__ == "__main__":
    sys.exit(main())

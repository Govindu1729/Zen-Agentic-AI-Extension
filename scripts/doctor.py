#!/usr/bin/env python3
"""
Zen Agentic Extension — Self-Diagnosis Tool

One-command health check across macOS, Linux, and Windows.
Diagnoses common installation and runtime issues without requiring a browser.

Usage:
    python3 scripts/doctor.py
    
Exit code 0 if all checks pass, 1 if any check fails.
"""
from __future__ import annotations

import json
import os
import platform
import shutil
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NATIVE_HOST = ROOT / "native-host" / "target" / "release" / ("zen-agentic-native.exe" if platform.system() == "Windows" else "zen-agentic-native")
ML_SCRIPT = ROOT / "ml-backend" / "nlp_processor.py"
WEBEXT = ROOT / "webextension"
MANIFEST_TEMPLATE = ROOT / "zen_agentic_native.json"

PASS, FAIL, WARN = "PASS", "FAIL", "WARN"
results: list[tuple[str, str, str]] = []


def record(name: str, status: str, detail: str = "") -> None:
    results.append((status, name, detail))
    icon = {"PASS": "✓", "FAIL": "✗", "WARN": "⚠"}[status]
    print(f"  [{icon}] {name}" + (f" — {detail}" if detail else ""))


def check_platform() -> None:
    """Detect OS and architecture."""
    system = platform.system()
    arch = platform.machine()
    record("Platform detected", PASS, f"{system} ({arch})")


def check_rust() -> None:
    """Check if Rust/Cargo is installed."""
    cargo = shutil.which("cargo")
    if cargo:
        record("Rust/Cargo installed", PASS, cargo)
    else:
        record("Rust/Cargo installed", FAIL, "Install from https://rustup.rs")


def check_python() -> None:
    """Check Python version and availability."""
    python = sys.executable
    version = platform.python_version()
    major, minor = map(int, version.split(".")[:2])
    if major >= 3 and minor >= 9:
        record("Python version", PASS, f"{version} ({python})")
    else:
        record("Python version", FAIL, f"Need Python 3.9+, found {version}")


def check_node() -> None:
    """Check if Node.js is installed (for web-ext tooling)."""
    node = shutil.which("node")
    if node:
        version = subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip()
        record("Node.js installed", PASS, f"{version} ({node})")
    else:
        record("Node.js installed", WARN, "Optional: needed for web-ext sign/package")


def check_native_host_binary() -> None:
    """Check if native host binary exists and is executable."""
    if not NATIVE_HOST.exists():
        record("Native host binary", FAIL, f"Not found: {NATIVE_HOST}\n    Run: cd native-host && cargo build --release")
        return
    
    if platform.system() != "Windows":
        if not os.access(NATIVE_HOST, os.X_OK):
            record("Native host binary", FAIL, f"Not executable: {NATIVE_HOST}\n    Run: chmod +x {NATIVE_HOST}")
            return
    
    size_mb = NATIVE_HOST.stat().st_size / (1024 * 1024)
    record("Native host binary", PASS, f"{NATIVE_HOST} ({size_mb:.1f} MB)")


def check_native_host_ping() -> None:
    """Send a ping to the native host and verify response."""
    if not NATIVE_HOST.exists():
        record("Native host responds", FAIL, "Binary not built")
        return
    
    try:
        payload = json.dumps({"id": "doctor_ping", "method": "ping", "params": {}}).encode("utf-8")
        frame = struct.pack("<I", len(payload)) + payload
        
        proc = subprocess.run(
            [str(NATIVE_HOST)],
            input=frame,
            capture_output=True,
            timeout=10,
        )
        
        if proc.returncode != 0:
            record("Native host responds", FAIL, f"Exit code {proc.returncode}: {proc.stderr.decode()[:200]}")
            return
        
        data = proc.stdout
        if len(data) < 4:
            record("Native host responds", FAIL, "No response data")
            return
        
        (length,) = struct.unpack("<I", data[:4])
        response = json.loads(data[4:4+length])
        
        if response.get("result", {}).get("pong"):
            record("Native host responds", PASS, "pong received")
        else:
            record("Native host responds", FAIL, f"Unexpected response: {response}")
    
    except subprocess.TimeoutExpired:
        record("Native host responds", FAIL, "Timed out after 10s")
    except Exception as exc:
        record("Native host responds", FAIL, repr(exc))


def check_ml_backend() -> None:
    """Check ML backend script and run selftest."""
    if not ML_SCRIPT.exists():
        record("ML backend script", FAIL, f"Not found: {ML_SCRIPT}")
        return
    
    record("ML backend script", PASS, str(ML_SCRIPT))
    
    try:
        proc = subprocess.run(
            [sys.executable, str(ML_SCRIPT), "--selftest"],
            capture_output=True,
            text=True,
            timeout=30,
        )
        
        if "SELFTEST OK" in proc.stdout:
            record("ML backend selftest", PASS, "SELFTEST OK")
        else:
            record("ML backend selftest", FAIL, proc.stdout[:200] or proc.stderr[:200])
    
    except Exception as exc:
        record("ML backend selftest", FAIL, repr(exc))


def check_extension_manifest() -> None:
    """Validate extension manifest.json."""
    manifest_path = WEBEXT / "manifest.json"
    if not manifest_path.exists():
        record("Extension manifest", FAIL, f"Not found: {manifest_path}")
        return
    
    try:
        manifest = json.loads(manifest_path.read_text())
        record("Extension manifest", PASS, f"version {manifest.get('version', 'unknown')}")
    except json.JSONDecodeError as exc:
        record("Extension manifest", FAIL, f"Invalid JSON: {exc}")
        return
    
    # Check referenced files exist
    missing = []
    for script in manifest.get("background", {}).get("scripts", []):
        if not (WEBEXT / script).exists():
            missing.append(script)
    
    for cs in manifest.get("content_scripts", []):
        for script in cs.get("js", []):
            if not (WEBEXT / script).exists():
                missing.append(script)
    
    if missing:
        record("Manifest referenced files", FAIL, f"Missing: {missing}")
    else:
        record("Manifest referenced files", PASS, "All scripts exist")


def check_native_manifest_template() -> None:
    """Validate native messaging manifest template."""
    if not MANIFEST_TEMPLATE.exists():
        record("Native manifest template", FAIL, f"Not found: {MANIFEST_TEMPLATE}")
        return
    
    try:
        manifest = json.loads(MANIFEST_TEMPLATE.read_text())
        record("Native manifest template", PASS, f"name={manifest.get('name')}")
    except json.JSONDecodeError as exc:
        record("Native manifest template", FAIL, f"Invalid JSON: {exc}")


def check_native_messaging_registration() -> None:
    """Check if native messaging manifest is registered in the right OS location."""
    system = platform.system()
    
    if system == "Darwin":  # macOS
        candidates = [
            Path.home() / "Library/Application Support/Zen/NativeMessagingHosts/zen_agentic_native.json",
            Path.home() / "Library/Application Support/Mozilla/NativeMessagingHosts/zen_agentic_native.json",
        ]
    elif system == "Windows":
        appdata = Path(os.environ.get("APPDATA", ""))
        candidates = [
            appdata / "Zen/NativeMessagingHosts/zen_agentic_native.json",
            appdata / "Mozilla/NativeMessagingHosts/zen_agentic_native.json",
        ]
    else:  # Linux
        candidates = [
            Path.home() / ".zen/native-messaging-hosts/zen_agentic_native.json",
            Path.home() / ".mozilla/native-messaging-hosts/zen_agentic_native.json",
            Path.home() / ".var/app/app.zen_browser.zen/config/zen/native-messaging-hosts/zen_agentic_native.json",
        ]
    
    found = [p for p in candidates if p.exists()]
    
    if found:
        record("Native messaging registered", PASS, str(found[0]))
    else:
        record("Native messaging registered", WARN, "Not registered. Run installer: ./scripts/install.sh or install-windows.ps1")


def check_extension_js_parse() -> None:
    """Check if all extension JS files parse cleanly."""
    node = shutil.which("node")
    if not node:
        record("Extension JS parse", WARN, "Node.js not installed, skipping")
        return
    
    files = [
        WEBEXT / "background.js",
        WEBEXT / "sidebar.js",
        WEBEXT / "content.js",
        WEBEXT / "agent-task-runner.js",
        WEBEXT / "src/playground/mcp-playground.js",
        WEBEXT / "src/inspector/element-inspector.js",
    ]
    
    failed = []
    for path in files:
        if not path.exists():
            failed.append(f"{path.name} (missing)")
            continue
        
        proc = subprocess.run([node, "--check", str(path)], capture_output=True, text=True)
        if proc.returncode != 0:
            failed.append(path.name)
    
    if failed:
        record("Extension JS parse", FAIL, f"Failed: {failed}")
    else:
        record("Extension JS parse", PASS, f"{len(files)} files")


def main() -> int:
    print("=== Zen Agentic Extension — Self-Diagnosis ===\n")
    
    print("[Platform]")
    check_platform()
    
    print("\n[Dependencies]")
    check_rust()
    check_python()
    check_node()
    
    print("\n[Native Host]")
    check_native_host_binary()
    check_native_host_ping()
    
    print("\n[ML Backend]")
    check_ml_backend()
    
    print("\n[Extension]")
    check_extension_manifest()
    check_native_manifest_template()
    check_native_messaging_registration()
    check_extension_js_parse()
    
    failed = [r for r in results if r[0] == FAIL]
    warned = [r for r in results if r[0] == WARN]
    
    print("\n=== Summary ===")
    print(f"{len(results) - len(failed) - len(warned)}/{len(results)} checks passed")
    
    if failed:
        print(f"\n{len(failed)} failure(s):")
        for _, name, detail in failed:
            print(f"  ✗ {name}: {detail}")
    
    if warned:
        print(f"\n{len(warned)} warning(s):")
        for _, name, detail in warned:
            print(f"  ⚠ {name}: {detail}")
    
    if not failed:
        print("\n✓ All critical checks passed.")
        return 0
    else:
        print("\n✗ Some checks failed. See docs/TROUBLESHOOTING.md for fixes.")
        return 1


if __name__ == "__main__":
    sys.exit(main())
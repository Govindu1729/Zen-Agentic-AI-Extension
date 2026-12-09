#!/usr/bin/env bash
# Zen Agentic Extension - Cross-platform installer (macOS + Linux)
# Usage: ./scripts/install.sh [--release]
#
# Builds the Rust native host, registers the native messaging manifest for
# Zen Browser / Firefox (whichever is present), and prints load instructions.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
NATIVE_HOST_DIR="$PROJECT_DIR/native-host"
EXT_ID="zen-agentic-ai@localhost"
HOST_NAME="zen_agentic_native"

OS="$(uname -s)"
echo "=== Zen Agentic Extension Installer ($OS) ==="

# --- Step 0: prerequisites -------------------------------------------------
if ! command -v cargo &>/dev/null; then
    echo "❌ Rust/Cargo not found. Install it first:"
    echo "   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
    exit 1
fi

if ! command -v python3 &>/dev/null; then
    echo "⚠️  python3 not found — ML backend features will be unavailable."
fi

# --- Step 1: build native host ---------------------------------------------
echo "Step 1: Building native host..."
cd "$NATIVE_HOST_DIR"
if [[ "${1:-}" == "--release" ]]; then
    cargo build --release --quiet
    BINARY_PATH="$NATIVE_HOST_DIR/target/release/zen-agentic-native"
else
    cargo build --quiet
    BINARY_PATH="$NATIVE_HOST_DIR/target/debug/zen-agentic-native"
fi

if [[ ! -f "$BINARY_PATH" ]]; then
    echo "❌ Build failed - binary not found"
    exit 1
fi
echo "✓ Binary: $BINARY_PATH"

# --- Step 2: locate browser + native messaging directory -------------------
echo "Step 2: Registering native messaging manifest..."

manifest_dirs=()
case "$OS" in
    Darwin)
        manifest_dirs+=(
            "$HOME/Library/Application Support/Zen/NativeMessagingHosts"
            "$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
        )
        ;;
    Linux)
        manifest_dirs+=(
            "$HOME/.zen/native-messaging-hosts"
            "$HOME/.mozilla/native-messaging-hosts"
            "$HOME/.var/app/app.zen_browser.zen/config/zen/native-messaging-hosts"
        )
        ;;
    *)
        echo "❌ Unsupported OS: $OS (use scripts/install-windows.ps1 on Windows)"
        exit 1
        ;;
esac

# Prefer a directory whose browser actually exists, else the first one.
chosen=""
for dir in "${manifest_dirs[@]}"; do
    parent="$(dirname "$(dirname "$dir")")"
    if [[ -d "$parent" ]]; then
        chosen="$dir"
        break
    fi
done
[[ -z "$chosen" ]] && chosen="${manifest_dirs[0]}"

mkdir -p "$chosen"

# Escape backslashes for JSON path (Linux paths are fine as-is)
cat > "$chosen/$HOST_NAME.json" <<EOF
{
  "name": "$HOST_NAME",
  "description": "Zen Agentic AI Native Host",
  "path": "$BINARY_PATH",
  "type": "stdio",
  "allowed_extensions": ["$EXT_ID"]
}
EOF
echo "✓ Manifest written: $chosen/$HOST_NAME.json"

# --- Step 3: smoke test ------------------------------------------------------
echo "Step 3: Running smoke test..."
if python3 "$PROJECT_DIR/scripts/smoke_test.py" --binary "$BINARY_PATH" >/tmp/zen-smoke.log 2>&1; then
    echo "✓ Smoke test passed"
    tail -2 /tmp/zen-smoke.log || true
else
    echo "⚠️  Smoke test reported failures (see /tmp/zen-smoke.log):"
    tail -8 /tmp/zen-smoke.log || true
fi

# --- Step 4: platform-specific notes ---------------------------------------
echo ""
echo "=== Installation Complete ==="
case "$OS" in
    Darwin)
        echo ""
        echo "Grant screen recording permission (one-time):"
        echo "  System Settings → Privacy & Security → Screen & System Audio Recording"
        echo "  Add: $BINARY_PATH"
        ;;
    Linux)
        echo ""
        echo "Linux notes:"
        echo "  - Screen capture uses X11 (Wayland sessions: enable XWayland or use X11 session)."
        echo "  - On flatpak Zen, the manifest above targets the flatpak config dir."
        ;;
esac

echo ""
echo "Load the extension:"
echo "  1. Open Zen Browser"
echo "  2. about:debugging#/runtime/this-firefox"
echo "  3. 'Load Temporary Add-on' → select:"
echo "     $PROJECT_DIR/webextension/manifest.json"

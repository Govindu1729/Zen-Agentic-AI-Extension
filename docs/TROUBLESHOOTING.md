# Troubleshooting Guide

Common installation and runtime issues across macOS, Windows, and Linux, with
verified fixes. If you hit something not listed here, open an issue with the
output of `python3 scripts/smoke_test.py` attached.

---

## 1. "Native host not found" / connection fails immediately

The browser cannot find or launch `zen_agentic_native`.

**Checklist (all platforms):**

1. The native host binary exists:
   - macOS/Linux: `native-host/target/release/zen-agentic-native`
   - Windows: `native-host\target\release\zen-agentic-native.exe`
2. The native messaging manifest is registered in the right directory:

   | Platform | Manifest location |
   |---|---|
   | macOS (Zen) | `~/Library/Application Support/Zen/NativeMessagingHosts/zen_agentic_native.json` |
   | macOS (Firefox) | `~/Library/Application Support/Mozilla/NativeMessagingHosts/zen_agentic_native.json` |
   | Windows | `%APPDATA%\Zen\NativeMessagingHosts\zen_agentic_native.json` (or `Mozilla\...`) |
   | Linux (Zen) | `~/.zen/native-messaging-hosts/zen_agentic_native.json` |
   | Linux (Firefox) | `~/.mozilla/native-messaging-hosts/zen_agentic_native.json` |
   | Linux (Zen Flatpak) | `~/.var/app/app.zen_browser.zen/config/zen/native-messaging-hosts/zen_agentic_native.json` |

3. The manifest's `path` field points to the **absolute** path of the binary
   and the binary is executable (`chmod +x` on macOS/Linux).
4. The manifest's `allowed_extensions` contains `zen-agentic-ai@localhost`
   (this must match the extension id in `webextension/manifest.json`).

**Easiest fix:** re-run the installer, which handles all of the above:

```bash
# macOS / Linux
./scripts/install.sh --release
```
```powershell
# Windows
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
```

---

## 2. Windows: manifest written with a BOM is rejected

Windows PowerShell 5.1's `Out-File -Encoding utf8` prepends a UTF-8 BOM.
Firefox/Zen refuse to parse native messaging manifests that start with a BOM
and the host silently never connects.

**Fix:** the installer now writes the manifest with
`[System.IO.File]::WriteAllText(..., UTF8Encoding($false))` (no BOM). If you
created the manifest manually, re-save it as "UTF-8 without BOM" (Notepad:
File → Save As → Encoding: UTF-8; VS Code: bottom-right encoding menu →
"Save with Encoding" → UTF-8).

Verify no BOM:
```powershell
$bytes = [System.IO.File]::ReadAllBytes("$env:APPDATA\Zen\NativeMessagingHosts\zen_agentic_native.json")
"{0:X2} {1:X2} {2:X2}" -f $bytes[0], $bytes[1], $bytes[2]   # must NOT be EF BB BF
```

---

## 3. Windows: "python3 is not recognized" / ML features fail

The native host looks for Python in this order:
1. `ZEN_AGENTIC_PYTHON` environment variable (set this to override everything)
2. `python`, then `py -3`, then `python3` on PATH

**Fix:**
- Install Python 3 from https://python.org (check "Add to PATH" during install), **or**
- Point the host at your interpreter explicitly:
  ```powershell
  [Environment]::SetEnvironmentVariable("ZEN_AGENTIC_PYTHON", "C:\Path\To\python.exe", "User")
  ```
  then restart Zen Browser (env vars are read at process start).

Note: the ML backend is stdlib-only — no `pip install` is required.

---

## 4. macOS: "Screen Recording permission not granted"

Screen capture on macOS requires explicit TCC permission.

**Fix:**
1. System Settings → Privacy & Security → **Screen & System Audio Recording**
2. Click **+**, navigate to the built binary
   (`native-host/target/release/zen-agentic-native`), and add it.
3. **Restart Zen Browser** — TCC permissions are only re-read at process start.

If the binary was rebuilt, macOS may ask again (the code signature changed).

---

## 5. Linux: screen capture returns nothing

Screen capture on Linux is currently a **stub** (returns no frame). This is a
known limitation, tracked in DEV_ROADMAP.md. Everything else (native
messaging, MCP tools, ML backend) works on Linux.

- X11 sessions: stub detects `$DISPLAY`.
- Wayland sessions: stub detects `$WAYLAND_DISPLAY`, but no frames are
  captured yet on either.
- Flatpak Zen: manifests must go in the Flatpak config dir (the installer
  handles this automatically).

---

## 6. Extension loads but sidebar says "Disconnected"

1. Open the browser console in the sidebar (about:debugging → Inspect) and
   look for `[Zen Agentic]` log lines.
2. Common causes:
   - Native manifest registered for the wrong browser (Zen vs Firefox dirs).
   - Binary path in manifest has a typo or relative path.
   - Extension id mismatch: manifest `allowed_extensions` must equal the
     `browser_specific_settings.gecko.id` in `webextension/manifest.json`.
3. The background script retries 5 times with backoff; after that it reports
   a hard error. Reload the add-on to reset.

---

## 7. "Load Temporary Add-on" disappears after restart

Temporary add-ons are removed when the browser restarts. This is expected.
For a permanent install, sign the extension:

```bash
cd webextension
npx web-ext sign --channel=unlisted
```

(requires a Mozilla addons.org API key — see https://addons-server.readthedocs.io/)

---

## 8. Smoke test failures

Run the full suite to see exactly what broke:

```bash
python3 scripts/smoke_test.py            # uses target/release binary
python3 scripts/smoke_test.py --binary /path/to/binary
```

The 32 checks cover: native protocol framing, MCP tool catalog, RAG
store+query end-to-end, both ML wire protocols, JS parse checks for all six
extension scripts, and manifest integrity. Any failure prints the exact
payload involved.

For a broader health check (platform, dependencies, native messaging
registration), run `python3 scripts/doctor.py` — 13 checks across all
three OSes.

---

## 9. Build failures

| Symptom | Fix |
|---|---|
| `cargo: command not found` | Install Rust: https://rustup.rs |
| `error: linker cc not found` (Linux) | `sudo apt install build-essential` |
| `link.exe not found` (Windows) | Install "Desktop development with C++" in Visual Studio Build Tools |
| macOS: `framework not found CoreServices` | `xcode-select --install` |
| Python 3.14+ deprecation warnings | Harmless; backend targets 3.9+ |

---

## 10. Getting help

- Re-run and attach: `python3 scripts/smoke_test.py`
- Browser-side logs: about:debugging → this-firefox → Zen Agentic AI → Inspect
- Native host logs: set `RUST_LOG=zen_agentic_native=debug` before launching
  the browser (stderr of the native host process).
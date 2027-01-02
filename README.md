# Zen Agentic Extension

![Zen Agentic AI — agentic AI for Zen Browser](assets/brand/readme-banner.png)

An agentic AI WebExtension for Zen Browser integrating Model Context Protocol (MCP), Native Messaging, and Local Machine Learning.

## Architecture Overview

This project bridges Zen Browser (Firefox fork) with local AI agents through a modular architecture:

- **WebExtension**: Vanilla-JS sidebar UI (chat, MCP Playground, element inspector, session recording) using the WebExtensions API (Manifest V3)
- **Native Host**: Rust binary handling IPC, screen capture, and the MCP server
- **ML Backend**: Python subprocess (stdlib-only) for NLP, embeddings, and Agentic RAG
- **MCP Integration**: 19 standardised tools for Claude Desktop, Cursor, VS Code, Copilot, and other MCP clients (see [docs/MCP_CLIENT_INTEGRATION.md](docs/MCP_CLIENT_INTEGRATION.md) for setup)

## Project Structure

```
zen-agentic-extension/
├── native-host/          # Rust native messaging host
│   ├── src/
│   │   ├── main.rs       # Entry point & message loop
│   │   ├── ipc.rs        # 32-bit length-prefixed native messaging protocol
│   │   ├── mcp_server.rs # Model Context Protocol server (19 tools, 3 resources)
│   │   ├── ml_bridge.rs  # Async Rust <-> Python IPC for the ML backend
│   │   ├── screen_capture_kit.rs  # Cross-platform screen capture (macOS/CoreGraphics; Windows/Linux stubs)
│   │   └── webdriver_bidi.rs      # WebDriver BiDi integration
│   ├── Cargo.toml
│   └── Cargo.lock
├── webextension/         # WebExtension (Manifest V3, v0.4.0)
│   ├── src/
│   │   ├── playground/mcp-playground.js   # Interactive MCP tool playground
│   │   └── inspector/element-inspector.js # AI-native element inspector overlay
│   ├── background.js     # Service worker: native messaging, routing, agent loop, session store
│   ├── content.js        # Page text extraction, DOM snapshots, page actions
│   ├── session-recorder.js # Session recording content script (Phase 2.1)
│   ├── sidebar.html/js   # Sidebar UI (chat, tools, consent flows, sessions tab)
│   ├── icons/            # Toolbar and sidebar icons (the only icon set)
│   ├── manifest.json
│   └── package.json
├── ml-backend/           # Python ML pipeline (stdlib-only, no cloud)
│   ├── nlp_processor.py  # Sentiment, entities, keywords, embeddings, RAG store/query
│   └── requirements.txt
├── sdk/                  # TypeScript SDK (@zen-agentic/sdk)
│   ├── src/
│   │   ├── client.ts     # Typed ZenAgenticClient (all 19 tools)
│   │   ├── transport.ts  # Native-messaging framing (4-byte LE length + JSON)
│   │   ├── types.ts      # IPC + MCP type definitions
│   │   ├── generate-types.ts  # JSON schema -> TypeScript generator
│   │   └── cli.ts        # zen-agentic-sdk CLI (ping/tools/call/generate-types)
│   ├── test/run.js       # 9 tests against the live native host
│   └── package.json
├── assets/brand/         # Logo mark, README banner, store promo SVG/PNG sources
├── docs/                 # Documentation
│   ├── ARCHITECTURE.md
│   ├── setup-guide.md
│   ├── COMPETITIVE_ANALYSIS.md
│   ├── TROUBLESHOOTING.md
│   ├── MCP_CLIENT_INTEGRATION.md
│   └── OLLAMA_INTEGRATION.md
├── scripts/              # Build, install & verification
│   ├── build-native.sh
│   ├── install.sh        # macOS + Linux installer
│   ├── install-macos.sh
│   ├── install-windows.ps1
│   ├── smoke_test.py     # 35-check end-to-end smoke test
│   └── doctor.py         # 13-check self-diagnosis (platform, deps, native host, ML, extension)
├── cli/                  # Token-efficient agent CLI (wraps the SDK)
│   ├── zen.js            # zen ping|tools|schema|extract|links|search|store|ask|click|scroll
│   └── test.js           # 14 CLI contract tests
├── .github/workflows/ci.yml  # CI: build+test+smoke on win/mac/linux + clippy + shellcheck
├── zen_agentic_native.json   # Native messaging manifest template (validated by smoke test)
├── skills/               # Agensi.io marketplace skill definitions
├── PROOF.md              # Verified build/test/install evidence
└── DEV_ROADMAP.md        # Product roadmap
```

## Platform Support

| Feature | macOS (Apple Silicon) | Windows | Linux |
|---------|----------------------|---------|-------|
| Screen Capture | ✅ ScreenCaptureKit + TCC | 🔄 DXGI Desktop Duplication (stub) | 🔄 X11/Wayland (stub) |
| Native Messaging | ✅ Full support | ✅ Full support | ✅ Full support |
| WebDriver BiDi | ✅ GeckoDriver | ✅ GeckoDriver | ✅ GeckoDriver |
| MCP Server | ✅ Full support | ✅ Full support | ✅ Full support |
| Security/HITL Confirmation | ✅ Prompted flows | ✅ Prompted flows | ✅ Prompted flows |

## Security & Human-in-the-Loop

This extension exposes deep browser internals to AI agents. **Strong security controls are mandatory.**

### Confirmation Flows for Destructive Operations

| Operation | Risk Level | Confirmation Required |
|-----------|------------|----------------------|
| Navigation to new URLs / tab creation / tab closure | 🔴 High | ✅ Always |
| Click elements / type text / execute script | 🟠 Medium | ✅ Unless user-configured |
| Sentiment analysis / entity extraction / RAG queries | 🟡 Low | ❌ No (safe read-only) |
| Screen capture (macOS) / permission checks | ℹ️ Info | ⚠️ Remind once |

### How It Works

1. **Confirmation Dialog** — User is prompted before any potentially destructive action
2. **Per-operation consent** — Each action type requires explicit approval
3. **Global allowlist** — Users can mark trusted operations never to ask again
4. **Audit logging** — All confirmed operations are logged

### Confirmation UI

The sidebar includes modal confirmation prompts for:
- Clicking DOM elements
- Typing text into forms/inputs
- Navigating to new URLs
- Executing JavaScript

Users can opt-out of future prompts for specific operation types via a global allowlist.

### Safe Operations (No Confirmation Needed)

- Sentiment analysis
- Entity extraction
- Keyword extraction
- Text summarization
- Embedding generation
- RAG queries (read-only)
- Page content extraction

### Auditing

- All confirmed operations are logged with timestamps
- User consents are stored persistently
- Optional audit trail for compliance

## Installation

**Verified evidence that this builds and runs:** see [PROOF.md](PROOF.md).
**Why these features / what competitors lack:** see [docs/COMPETITIVE_ANALYSIS.md](docs/COMPETITIVE_ANALYSIS.md).

### macOS / Linux

```bash
git clone https://github.com/Govindu1729/Zen-Agentic-AI-Extension.git
cd Zen-Agentic-AI-Extension
chmod +x scripts/install.sh
./scripts/install.sh --release
```

### Windows

```powershell
git clone https://github.com/Govindu1729/Zen-Agentic-AI-Extension.git
cd Zen-Agentic-AI-Extension
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
```

Both installers: build the Rust native host, register the native messaging
manifest for Zen/Firefox (user-level directories only — no admin rights
needed), and run the smoke test (32 checks) automatically.

**Self-diagnosis**: Run `python3 scripts/doctor.py` to check platform, dependencies,
native host, ML backend, and extension integrity in one command (13 checks across macOS/Linux/Windows).

Hit a problem on any platform? See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)
for verified fixes covering manifest registration, Python detection, screen
capture permissions, and more.

## Manual Setup

### 1. Build Native Host
```bash
cd native-host
cargo build --release
```

### 2. Create Manifest
Create `~/Library/Application Support/Zen/NativeMessagingHosts/zen_agentic_native.json`:
```json
{
  "name": "zen_agentic_native",
  "description": "Zen Agentic AI Native Host",
  "path": "/absolute/path/to/native-host/target/release/zen-agentic-native",
  "type": "stdio",
  "allowed_extensions": ["zen-agentic-ai@localhost"]
}
```

### 3. Load Extension
1. Open Zen Browser
2. Navigate to `about:debugging#/runtime/this-firefox`
3. Click "Load Temporary Add-on"
4. Select `webextension/manifest.json`

### 4. Grant Screen Capture Permission
- System Settings → Privacy & Security → Screen & System Audio Recording
- Add `zen-agentic-native` to the list

## Next Steps

1. **Make extension permanent**: `npx web-ext sign` (requires Mozilla developer account)
2. **Cross-platform screen capture**: implement DXGI (Windows) and X11/Wayland (Linux) — macOS CoreGraphics works today
3. **ML upgrades**: swap heuristic NLP for local sentence-transformers embeddings (see DEV_ROADMAP.md)
4. **Phase 2.2/2.3**: VS Code pairing and automated test generation from recorded sessions (see DEV_ROADMAP.md)

Done in this release (v0.4.0): Manifest V3 port, live page-context injection for MCP tools, session recording & replay (Phase 2.1), AST-based UI wiring verification, human-in-the-loop confirmation flows, 19-tool MCP catalog wired to the live RAG backend, cross-OS installers, CI matrix, and a 34-check smoke test.

## License

MIT License - See LICENSE file for details

### Third-party assets

- **Lucide icons** (sidebar UI glyphs, inlined in `webextension/src/ui-icons.js`) — ISC License, https://lucide.dev

## Contributing

This is an architectural blueprint implementation. Contributions welcome for:
- Additional MCP tools
- Cross-platform screen capture
- ML model optimizations
- Security hardening

---

## Recent Improvements

- **Visual element picking (v0.4.1)**: the inspector overlay now works end-to-end — hover highlights with UID badges, click sends the picked element (selector, XPath, box, a11y role/states) to the sidebar, which shows a detail panel with HITL actions (Click / Type / Copy selector) and a "Copy as Agent Action" button that emits a ready-made agent task-runner step. Picked elements are stamped with a stable `data-zen-uid` that survives reloads and resolves through the agent loop.
- **Cross-platform hardening (v0.4.1)**: `sidebar_action` declared so Firefox/Zen open the real sidebar from the toolbar (Chrome/Edge keep the tab fallback); screen capture reports platform honestly instead of a macOS-only permission error on Windows/Linux; dropped unused `x11`/`winapi`/`windows`/`wayland` crates (faster Windows/Linux builds); CI now parse-checks every shipped JS file and shellcheck covers all installer scripts.
- **Visual identity (v0.4.0)**: new agent-node logo mark (charcoal + indigo→teal gradient), full icon set (16/32/48/96/128 incl. CWS-compliant 128px artwork with transparent padding), README banner, store promo assets (`store/assets/`: small 440×280 + marquee 1400×560), and 17 inline Lucide glyphs replacing emoji across the sidebar (records, tabs, tool buttons). Sources + regeneration steps in `assets/brand/`.
- **Session recording & replay (Phase 2.1, v0.4.0)**: record clicks, input, navigation, and DOM-mutation summaries per page; export a portable `.zen-session` file for bug reproductions; import and step through events with timeline view. Privacy-first: sessions stay local, password values never recorded, mutations stored as capped summaries. New "Sessions" tab in the sidebar.
- **Manifest V3 port (v0.3.0)**: service-worker-safe background (on-demand native reconnect, queued-message flush, UI connection polling), `action` button replaces `sidebar_action`, `<all_urls>` moved to `host_permissions`, blocking `webRequest` removed with an honest fallback message. One codebase for Chrome, Edge, and Firefox/Zen.
- **Live page context for MCP tools**: `call_mcp_tool` requests carry an injected `dom_state` snapshot from the content script, so `take_snapshot`, `get_tab_info`, `extract_page_content`, and friends return real page data instead of nulls.
- **UI wiring verification** (`scripts/verify_ui_wiring.py`): acorn AST checks that every `getElementById` target exists, every called helper resolves, and every shipped module is referenced — wired into the smoke test (34 checks). Caught two real sidebar load-crash bugs.
- **TypeScript SDK** (`sdk/`): Typed client for all 19 MCP tools over native-messaging framing, JSON-schema-to-TypeScript generator, CLI (`ping`/`tools`/`call`/`generate-types`), 9 tests against the live host, CI-integrated
- **Agent CLI** (`cli/zen.js`): Token-efficient terminal wrapper for agents — compact output, on-demand schemas, 14 contract tests; paired with the `zen-browser-cli` skill (Playwright-MCP pattern)
- **Ollama integration**: Optional local LLM planning for the agent task runner (falls back to keyword planning); see [docs/OLLAMA_INTEGRATION.md](docs/OLLAMA_INTEGRATION.md)
- **Agent task runner**: Local task execution loop (observe → plan → execute with HITL → stream progress). No cloud LLM required — uses local intent detection + keyword planning (or Ollama when available). Step-by-step progress visible in sidebar.
- **Content-script primitives**: `agent_observe`, `agent_click`, `agent_type`, `agent_scroll` for the task runner
- **Cross-platform screen capture**: macOS CoreGraphics working; Windows/DXGI and Linux/X11-Wayland stubs with consistent API surface
- **ML backend enhancement**: Intent detection, improved entity extraction, keyword caching, RAG store/query
- **MCP tool catalog**: 19 tools with full input schemas, wired to the live Python RAG backend
- **Working human-in-the-loop actions**: Sidebar click/type/navigate now execute in the page via the content script (previously routed to non-existent native methods)
- **Cross-OS Python detection**: Native host finds Python on macOS/Linux/Windows (`python3`/`python`/`py -3`, overridable via `ZEN_AGENTIC_PYTHON`)
- **Self-diagnosis**: `scripts/doctor.py` checks platform, dependencies, native host, ML backend, and extension integrity in one command
- **CI**: GitHub Actions matrix (Ubuntu/macOS/Windows) runs build, Rust tests, smoke test, JS parse checks on every push
- **Skills directory**: Structured for Agensi.io marketplace (Free/$19/$99 tiers, 70%/90% author share)
- **Zero-warning build**: `cargo build` and `cargo clippy` are clean
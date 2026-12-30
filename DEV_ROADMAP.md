# Zen Agentic Extension - Developer Experience Roadmap

## Vision
Make Zen Agentic AI the **go-to AI companion for web developers** — the extension they install first, recommend to teammates, and build workflows around.

---

## Phase 1: "Wow" Features (Weeks 1-2) — Ship Unique Value Immediately

### 1.1 Visual Element Inspector Panel — **TOP PRIORITY**
**Why devs love it:** Like Chrome DevTools Elements panel but AI-native — hover any element, get instant AI context (selector, computed styles, accessibility, network calls it triggers, related components).

**Implementation:**
- New sidebar tab: "Inspector"
- Content script injects hover overlay with UID badges
- Click element → opens detail panel with MCP tool suggestions
- One-click "Copy Selector", "Copy XPath", "Generate Playwright Code"

### 1.2 Interactive MCP Playground — **TOP PRIORITY**
**Why devs love it:** Test any MCP tool against the live page without writing code. See request/response JSON, iterate instantly.

**Implementation:**
- New sidebar tab: "Playground"
- Dropdown of all 19 MCP tools with live schema validation
- Run tool → see formatted result → copy as curl/JS/Python
- Save favorite tool combos as "Recipes"

### 1.3 AI Code Generation from DOM/Network
**Why devs love it:** "Generate Playwright test for this checkout flow" → gets working code instantly.

**Implementation:**
- Record user actions (click, type, navigate) → "Generate Test" button
- Output: Playwright, Cypress, Puppeteer, or raw WebDriver BiDi
- Include assertions, waits, selectors with fallbacks

---

## Phase 2: Dev Workflow Integration (Weeks 3-4)

### 2.1 Session Recording & Replay — ✅ done in v0.4.0
- Record: user actions (click/input/key/scroll), navigation, DOM-mutation summaries
  (network/console capture deferred: MV3 removed blocking webRequest; console
  capture would need per-page injection and is a candidate for 2.2)
- Export: `.zen-session` file (portable, shareable) from the sidebar Sessions tab
- Replay: import any `.zen-session`, step through events with a timeline view
- AI commentary: planned as an opt-in layer over the recorded event stream
  (local Ollama planning already exists in the task runner); team sharing is
  just sending the file

### 2.2 VS Code / Cursor Extension Pairing
- Install companion VS Code extension
- Sync: Selected element in browser ↔️ highlighted in editor
- "Open in Editor" from Inspector panel
- AI context shared bidirectionally

### 2.3 Automated Test Generation from Flows
- Record a user journey once
- AI generalizes: parameterizes data, adds assertions, handles flakiness
- Exports to project's test framework (detects from package.json)

---

## Phase 3: Community & Extensibility (Weeks 5-6)

### 3.1 Community Tool Marketplace
- MCP tools as installable packages (npm-style)
- `zen-agentic add @community/github-pr-reviewer`
- Ratings, reviews, download counts
- Revenue share for authors (Agensi.io integration ready)

### 3.2 Cross-Platform Screen Capture
- Windows: DXGI Desktop Duplication
- Linux: Wayland (PipeWire) + X11 fallback
- Unified API — same MCP tool works everywhere

### 3.3 Real-Time Collaboration
- Share live session via WebRTC
- Multiple devs see same Inspector, same Playground
- Cursor positions, selections synced
- Voice/video overlay option

---

## Phase 4: Polish & Distribution (Ongoing)

### 4.1 TypeScript SDK (NPM Package)
```bash
npm install @zen-agentic/sdk
```
```typescript
import { ZenAgent } from '@zen-agentic/sdk';
const agent = new ZenAgent();
const snapshot = await agent.takeSnapshot({ includeImages: true });
const testCode = await agent.generateTest('playwright', userActions);
```

### 4.2 One-Click Install
- Firefox Add-ons (AMO) — signed, auto-update
- Chrome Web Store — manifest V3
- Zen Browser native listing

### 4.3 Interactive Documentation
- Live examples in sidebar (runs against current page)
- "Try it now" buttons for every MCP tool
- Copy-paste ready snippets

---

## Success Metrics (Dev Love Indicators)

| Metric | Target | Why It Matters |
|--------|--------|----------------|
| Weekly active devs | 1,000+ | Real usage, not just installs |
| Test generations/day | 500+ | Core workflow adoption |
| Community tools published | 50+ | Ecosystem health |
| VS Code extension installs | 2,000+ | Workflow integration |
| Session shares/week | 200+ | Collaboration value |
| GitHub stars | 5,000+ | Community validation |

---

## Immediate Next Steps (This Week)

1. ✅ **Visual Element Inspector** — Content script overlay + sidebar panel
2. ✅ **MCP Playground** — Sidebar tab with tool runner
3. ✅ **Agent task runner** — Local task execution loop (observe → plan → execute with HITL), step-streaming progress in sidebar
4. ✅ **Self-diagnosis** — `scripts/doctor.py` (13 checks, all 3 OSes)
5. ✅ **Ollama integration** — Local LLM planning (fallback to keyword-based)
6. ✅ **MCP client integration docs** — One config block for Claude Desktop, Cursor, VS Code, etc.
7. ✅ **TypeScript SDK** — `sdk/` package: typed client, transport, schema-to-TS generator, CLI, 9 tests, CI-integrated
8. ✅ **CLI wrapper for skills** — `cli/zen.js` (14 contract tests) + `skills/zen-browser-cli.md` skill doc
9. ⏳ **npm publish** — `@zen-agentic/sdk` to npm registry (needs org name + auth)

---

## Technical Debt to Address

- [x] Migrate WebExtension to Manifest V3 (background service worker) — done in v0.3.0
- [ ] Add structured logging/telemetry (opt-in, privacy-first)
- [ ] Implement hot-reload for development workflow
- [ ] Add comprehensive error boundaries in sidebar
- [x] Write integration tests for native messaging round-trip — direct protocol
  tests in smoke_test.py + `scripts/verify_ui_wiring.py` (AST-based UI wiring,
  wired into smoke test, 33/33)

---

## Competitive Differentiation

| Feature | Zen Agentic | Chrome DevTools | Copilot | Cursor |
|---------|-------------|-----------------|---------|--------|
| AI-native element inspection | ✅ | ❌ | ❌ | ❌ |
| MCP tool playground | ✅ | ❌ | ❌ | ❌ |
| Local-first ML (privacy) | ✅ | ❌ | ❌ | ❌ |
| Session record/replay | ✅ | ⚠️ (manual) | ❌ | ❌ |
| Cross-editor sync | ✅ | ❌ | ❌ | ✅ |
| Community tool marketplace | ✅ | ❌ | ❌ | ❌ |
| Generate tests from actions | ✅ | ❌ | ⚠️ | ✅ |
| Works on any site (no config) | ✅ | ✅ | ❌ | ❌ |

---

## Notes for Implementation

**Architecture decisions:**
- Keep Rust native host as-is (stable, fast)
- Add new MCP tools for Inspector/Playground features
- Content script handles DOM interaction, communicates via background
- Sidebar uses vanilla JS (no build step) for fast iteration
- Python ML backend stays separate — only called via native host

**Security reminders:**
- All destructive actions require confirmation (already implemented)
- Screen capture permission explicit per-session
- No data leaves machine unless user shares session file
- Audit log for all AI actions

---

*Last updated: 2026-11-11*
*Owner: Govindu Srimaan*
*Repo: github.com/Govindu1729/Zen-Agentic-AI-Extension*
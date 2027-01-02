# Overnight Improvement Plan — 2026-12-31

Owner-approved autonomous task. Constraints: privacy-first (no cloud deps),
MV3-safe, Rust + vanilla-JS stack, don't break the 19 MCP tools, keep
tests/build green, commit per logical change.

## Repo study (done)

- Rust native host: 668-line main.rs (IPC dispatch), 1336-line mcp_server.rs
  (19 tools + 3 resources defined), ml_bridge.rs (async stdio JSON-RPC to
  Python), screen_capture_kit.rs, webdriver_bidi.rs.
- ML backend: 486-line stdlib-only nlp_processor.py (sentiment, entities,
  summary, keywords, hash-embedding, intent, in-memory RAG).
- Extension: MV3, vanilla-JS sidebar (chat/Playground/Inspector/Sessions),
  background SW (native port, session store), content.js, agent-task-runner.js
  (observe→plan→execute→HITL loop, Ollama planner + keyword fallback).
- SDK (TS) + CLI: typed MCP client over native transport.
- Baseline green: 35/35 smoke, 14/14 CLI tests, tsc clean, cargo check clean.

## Gaps found (research-backed)

| # | Gap | Evidence |
|---|-----|----------|
| G1 | MCP **resources unreachable**: 3 resources registered but no IPC method to list/read them | `list_resources` only used in tests; no `list_mcp_resources`/`read_resource` in main.rs |
| G2 | No **prompts** capability (MCP spec server/prompts) | zero prompt templates |
| G3 | **Form-filling planner is a stub** (TODO in agent-task-runner.js:281) | `form_filling` step sends empty fields |
| G4 | `get_screen_capture` MCP tool is a stub pointing at raw IPC | execute_get_screen_capture returns "use capture_frame" |
| G5 | Keyword planner misses common tasks (extract links, find element, compare) | planWithKeywords only 6 intents |

## Adoption plan (implemented order)

### 1. Expose MCP resources + prompts (G1, G2) — Rust
- `list_mcp_resources` IPC method + `read_resource(uri, dom_state?)`.
- Implement real reads: current-tab (from injected dom_state), history
  (empty w/ honest note), cookies (honest note — MV3 removed webRequest/cookie
  access from host; document that).
- Add 3 prompt templates (page-summarizer, form-autofill, session-replay)
  with arguments; `list_mcp_prompts` + `get_prompt(name, args)` IPC.
- SDK: listResources/readResource/listPrompts/getPrompt. CLI:
  `zen resources`, `zen prompts`, `zen prompt <name>`.
- Tests: Rust unit tests + smoke checks + CLI test coverage.

### 2. Form-filling planner (G3) — JS
- Content script already supports agent_observe; add `agent_form_scan` to
  enumerate fields; planner scans → maps task mentions to fields → emits
  per-field agent_type steps with HITL preserved.
- Tests: wiring check + smoke.

### 3. get_screen_capture honesty (G4) — Rust
- Return explicit `requires_capture_frame: true` guidance instead of
  misleading "capture_available"; document in tool description.
  (Real frame return would bloat MCP content path; keep capture_frame IPC.)

### 4. Keyword planner expansion (G5) — JS
- Add extract-links / find-element / analyze tasks; better regex targets.

## Rejected (with reasons)

- **sentence-transformers/chromadb/torch** (requirements.txt Phase-4 notes):
  heavy deps, violates stdlib-only promise and privacy-first simplicity;
  revisit only with user sign-off.
- **MCP structuredContent/outputSchema per tool**: would change the response
  envelope for all 19 tools; churn vs. benefit this session; defer.
- **WebRTC collaboration (roadmap 3.3)**: cloud-ish signaling, out of scope.
- **VS Code pairing (roadmap 2.2)**: needs a second codebase; out of scope.
- **numpy/requests in requirements.txt**: unused by the stdlib backend today;
  leave as documented optional (no churn).

## Blocker log

- (none yet)

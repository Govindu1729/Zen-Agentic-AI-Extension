# Zen Browser CLI Skill

**Skill ID**: `zen-browser-cli`
**Version**: `0.1.0`
**Author**: `Govindu Srimaan`
**License**: `MIT`

## When to use

- "control Zen Browser from the terminal/agent"
- "extract/analyze/search the current page"
- "store/query local knowledge base (RAG)"
- "click/scroll page elements headlessly"
- Any browser-automation task where loading the full MCP tool schemas into context would waste tokens.

## Why a CLI, not MCP

The native host exposes 19 MCP tools. Loading all their schemas into an agent's
context costs thousands of tokens. This skill instead uses the `zen` CLI:
commands are short, output is compact and truncated, and schemas are fetched
on demand (`zen schema <tool>`). One source of truth: the same Rust binary
the browser extension uses.

## Prerequisites

- Native host built: `cd native-host && cargo build --release`
- SDK built: `cd sdk && npm install && npx tsc -p tsconfig.json`
- Binary path: auto-detected, or set `ZEN_AGENTIC_NATIVE=/abs/path/to/zen-agentic-native`

## Procedure

1. **Verify the host**: run `zen ping`. Expect `ok` and exit 0. On failure, run `python3 scripts/doctor.py` and fix the reported issue before continuing.
2. **Discover tools if needed**: `zen tools` lists `r`/`w` + names only. Get one schema with `zen schema <tool>` — never load all schemas.
3. **Read the page**: `zen extract` (NLP analysis) or `zen text` (clean text) or `zen tab` (URL/title). Output truncates at 4000 chars.
4. **Find things**: `zen search "<query>"` for text matches; `zen links internal` for page links; `zen snapshot` for element UIDs.
5. **Act** (each action is HITL-gated in the browser — a confirmation modal appears): `zen click <uid>` (uid from `zen snapshot`), `zen scroll up|down [px]`, `zen eval "<js>"`.
6. **Knowledge base**: `zen store notes.md` or `cat doc.txt | zen store -` to store; `zen ask "<query>" [top-k]` to retrieve. Store and ask are local-only; nothing leaves the machine.
7. **Verify every action** with a follow-up read (`zen tab`, `zen search`) before reporting success.

## Exit codes

- `0` success
- `1` host or tool error (message on stderr)
- `2` usage error

## Recovery

- `zen: SDK not built` → build the SDK (see Prerequisites).
- `binary not found` → build the native host or set `ZEN_AGENTIC_NATIVE`.
- Timeout → check the native host isn't already claimed by the browser extension (one instance at a time).

## Limits

- One native-host instance at a time; if the extension is connected, close it first.
- Page actions require Zen Browser running with the extension loaded.
- Screen capture is macOS-only today.

## Skill Metadata (for Agensi.io auto-ingestion)

```json
{
  "skill_id": "zen-browser-cli",
  "name": "Zen Browser CLI",
  "description": "Token-efficient terminal control of Zen Browser: extract, analyze, search, click, RAG — via the zen CLI",
  "category": "developer-tools",
  "tags": ["browser-automation", "cli", "zen-browser", "rag", "agents"],
  "version": "0.1.0",
  "author": "Govindu Srimaan",
  "license": "MIT",
  "price_tiers": ["free"],
  "platforms": ["macos", "windows", "linux"]
}
```
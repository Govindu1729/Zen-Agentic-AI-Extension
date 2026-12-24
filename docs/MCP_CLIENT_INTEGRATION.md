# MCP Client Integration Guide

Zen Agentic Extension exposes **19 MCP tools** through its native host, compatible with any MCP client (Claude Desktop, Cursor, VS Code, Copilot, Codex, etc.).

## Quick Setup

Add this config block to your MCP client:

```json
{
  "mcpServers": {
    "zen-agentic": {
      "command": "/absolute/path/to/zen-agentic-native",
      "args": []
    }
  }
}
```

**Replace** `/absolute/path/to/zen-agentic-native` with the actual path:

- **macOS**: `~/Projects/zen-extension/native-host/target/release/zen-agentic-native`
- **Linux**: `~/Projects/zen-extension/native-host/target/release/zen-agentic-native`
- **Windows**: `C:\\Users\\YourName\\Projects\\zen-extension\\native-host\\target\\release\\zen-agentic-native.exe`

---

## Client-Specific Instructions

### Claude Desktop

1. Open Claude Desktop → Settings → Developer → Edit Config
2. Add the `zen-agentic` block above to `claude_desktop_config.json`
3. Restart Claude Desktop

### Cursor

1. Open Cursor → Settings → MCP → Add new MCP Server
2. Name: `zen-agentic`
3. Command: `/absolute/path/to/zen-agentic-native`
4. Type: `stdio`

### VS Code (GitHub Copilot)

1. Open VS Code → Command Palette → "Preferences: Open User Settings (JSON)"
2. Add:
```json
{
  "github.copilot.chat.mcpServers": {
    "zen-agentic": {
      "command": "/absolute/path/to/zen-agentic-native",
      "args": []
    }
  }
}
```

### Codex CLI

```bash
codex mcp add zen-agentic /absolute/path/to/zen-agentic-native
```

### Claude Code

```bash
claude mcp add zen-agentic /absolute/path/to/zen-agentic-native
```

---

## Available Tools (19 total)

### Page Analysis
- `extract_page_content` — Extract text, sentiment, entities, keywords
- `analyze_page_structure` — Get DOM structure and layout
- `search_page_content` — Find text matches on the page
- `extract_links` — Get all hyperlinks
- `extract_text_content` — Raw text extraction
- `get_page_analysis` — Combined NLP analysis (sentiment + entities + intent)

### Interaction (HITL-gated)
- `click_by_uid` — Click element by unique ID
- `form_filling` — Fill form fields
- `scroll_page` — Scroll up/down
- `scroll_to_element` — Scroll element into view
- `evaluate_script` — Execute JavaScript in page context

### Tab & Network
- `get_tab_info` — Current tab URL, title, ID
- `list_network_requests` — Recent network requests
- `take_snapshot` — DOM snapshot with interactive elements

### RAG (Local, no cloud)
- `store_document` — Store text in local vector store
- `execute_rag_query` — Query stored documents by semantic similarity

### Screen Capture
- `get_screen_capture` — Capture screen (macOS only; Windows/Linux stubs)

---

## Example Prompts

Once connected, try these in your MCP client:

**Page analysis:**
> "Analyze the current page and extract key entities"

**RAG queries:**
> "Store this document: 'Zen Browser is a privacy-focused Firefox fork'"
> "Query the RAG store for privacy features"

**Page interaction:**
> "Take a snapshot of the current page"
> "Extract all links from this page"

**Network monitoring:**
> "List the last 20 network requests"

---

## Troubleshooting

**"Command not found" or "Failed to start server":**
- Verify the binary path is absolute (not `~/...`)
- Check the binary exists: `ls -l /path/to/zen-agentic-native`
- Run `python3 scripts/doctor.py` to diagnose

**"Connection refused" or timeout:**
- Ensure no other process is using the native messaging port
- Check Zen Browser is running (native host requires browser context)
- Verify native messaging manifest is registered: `ls ~/Library/Application\ Support/Zen/NativeMessagingHosts/zen_agentic_native.json` (macOS)

**Tools not appearing:**
- Restart your MCP client after adding the config
- Check client logs for MCP server startup errors
- Run `python3 scripts/smoke_test.py` to verify the native host works

---

## Architecture

The native host is a **Rust binary** that:
1. Speaks the MCP protocol over stdin/stdout
2. Routes tool calls to the Python ML backend (for NLP/RAG)
3. Communicates with Zen Browser via native messaging (for page interaction)
4. Captures screen content (macOS CoreGraphics)

**Local-first**: No cloud APIs, no API keys, no telemetry. All processing happens on your machine.

---

## Advanced: Custom Tool Extensions

To add custom tools:

1. Edit `native-host/src/mcp_server.rs`
2. Add tool definition in `list_tools()`
3. Implement handler in `execute_tool()`
4. Rebuild: `cd native-host && cargo build --release`

See `native-host/src/mcp_server.rs` for examples of the 19 built-in tools.

---

## Resources

- [Model Context Protocol spec](https://modelcontextprotocol.io/)
- [Playwright MCP](https://github.com/microsoft/playwright-mcp) — Similar accessibility-tree-first approach
- [browser-use](https://github.com/browser-use/browser-use) — Task-first agent pattern (our agent-task-runner.js follows this)
- [Zen Browser docs](https://docs.zen-browser.app/)

---

**Version**: 0.2.0  
**Last updated**: 2026-12-25  
**License**: MIT
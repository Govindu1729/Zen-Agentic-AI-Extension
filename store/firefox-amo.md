# Firefox Add-ons (AMO) Submission

**Status: ready to submit (MV3 since v0.3.0; Firefox supports MV3).**

## Account

1. Create account at https://addons.mozilla.org (requires confirmation email).
2. For API submissions: create JWT credentials at
   https://addons.mozilla.org/developer/firefox/profile/ (can use `web-ext sign`
   later; for manual upload just use the web UI).

## Upload

1. Go to https://addons.mozilla.org/developers/firefox/submit/
2. Upload `dist/zen-agentic-ai-<v>-source.zip` (choose "Source code" if you want
   AMO to sign; choose the .xpi for self-distribution/unlisted).
3. Fill in the listing fields below.

## Listing copy

- **Name:** Zen Agentic AI
- **Summary (135 chars):** Local-first agentic AI for your browser: MCP tools, page
  analysis, RAG, and automation — no cloud, no API keys.
- **Description:**

> Zen Agentic AI brings a local-first AI agent to Zen Browser and Firefox.
>
> - **Agent task runner** — describe a task in plain language; the extension
>   observes the page, plans, executes with your approval, and streams progress.
> - **19 MCP tools** — page extraction, analysis, RAG over local documents,
>   screenshots, form filling, and more, exposed over Model Context Protocol.
> - **Works with Claude, Cursor, and any MCP client** — via the bundled native
>   host and TypeScript SDK.
> - **100% local** — page data, RAG embeddings, and (optionally) LLM planning
>   via Ollama all run on your machine. No cloud APIs, no tracking, no accounts.
> - **Optional Ollama integration** — plug in a local LLM for smarter task
>   planning; off by default.
>
> Requires the Zen Agentic native host (Rust binary, installed separately from
> the GitHub repository). The extension works with reduced features without it.

- **Category:** "Accessibility" or "Other" (AI assistants category does not exist;
  pick "Other")
- **License:** MIT (matches LICENSE)
- **Homepage:** https://github.com/Govindu1729/Zen-Agentic-AI-Extension
- **Support email:** <ADD YOUR SUPPORT EMAIL>
- **Privacy policy:** <ADD URL — see PRIVACY_POLICY.md>

## Data collection declarations (AMO console)

- Data collected: **None** (all processing local)
- Single purpose: "Provide local AI agent capabilities for page analysis and
  browser automation."

## Review notes to include

> All processing is local: page content is analyzed on-device via a bundled
> native host; optional LLM planning calls only localhost Ollama when the user
> enables it. No telemetry, no third-party endpoints. Broad host permissions are
> required because the agent operates on whatever page the user is on.

## After approval

- Unlisted vs listed: start **unlisted** for beta, flip to listed once stable.
- Update version in `webextension/manifest.json` for each resubmission.

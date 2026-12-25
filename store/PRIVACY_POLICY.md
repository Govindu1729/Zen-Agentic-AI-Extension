# Privacy Policy — Zen Agentic AI

**Template — fill in contact details and host it at a public URL before submission.**

---

## Privacy Policy for Zen Agentic AI

*Last updated: <DATE>*

### Summary

Zen Agentic AI is a **local-first** browser extension. Your browsing data stays on
your device.

### Data we collect

**None.** The extension does not collect, transmit, or sell personal data. There is
no analytics, no telemetry, no tracking, and no accounts.

### How data is processed

- **Page analysis / RAG / agent tasks**: page content is processed on your device by
  a local native host (Rust binary) and local ML backend. Nothing leaves your machine.
- **Optional LLM planning**: if you enable the Ollama integration, task-planning
  prompts are sent to Ollama running on `localhost:11434` — your machine. If you
  configure a remote Ollama endpoint yourself, that endpoint's privacy policy applies.
- **Storage**: settings are stored locally via browser `storage` API.

### Permissions

The extension requests broad host permissions because the AI agent operates on the
webpage you are viewing. Every agent action that modifies a page (click, type,
navigate, form fill) requires your explicit confirmation in the sidebar.

### Third parties

The extension does not share data with third parties because it does not transmit
data anywhere.

### Contact

<YOUR EMAIL> · <GITHUB REPO URL>

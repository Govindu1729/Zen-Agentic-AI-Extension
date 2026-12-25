# Chrome Web Store Submission

**Status: BLOCKED — MV3 migration required.** Chrome rejects MV2 extensions for new
listings (MV2 deprecation: new listings closed, existing MV2 extensions lose support).
The current manifest uses MV2 with persistent background scripts.

## What must change for MV3

1. `manifest_version: 3`
2. `background.scripts` → `background.service_worker` (service workers cannot be
   persistent; `connectNative` works in SWs but idle termination drops the port —
   needs keepalive/reconnect logic)
3. `sidebar_action` has no Chrome equivalent — the sidebar UI must move to an
   **action popup** (`action.default_popup`) or a dedicated tab/window
4. `webRequest` permission: Chrome MV3 uses `webRequest` read-only or declarativeNetRequest;
   verify what background.js uses it for
5. `<all_urls>` → Chrome review will demand justification + possibly optional
   host permissions. Consider `activeTab` + optional permissions pattern.
6. Remote code policy: all code must be bundled (we are — plain JS, no eval, no
   remote scripts ✓)

## Submission checklist (once MV3 port exists)

- [ ] Developer account: https://chrome.google.com/webstore/devconsole ($5 one-time)
- [ ] Privacy policy URL (required)
- [ ] Single purpose description
- [ ] Permission justification text for each permission (see below)
- [ ] Screenshots (1280x800 or 640x400, 1-5) + promo tile
- [ ] YouTube/video demo link is often requested for agentic/automation extensions
- [ ] Data safety form: no data collected, no selling, no processing beyond app function
      — but disclose localhost Ollama calls if applicable

## Permission justifications (draft)

- `activeTab`, `tabs`: read current tab URL/title for page analysis and agent tasks
- `storage`: save user settings and RAG preferences locally
- `nativeMessaging`: communicate with the local Rust native host (MCP server)
- `webRequest`: monitor network activity for the network-inspection feature
- `<all_urls>`: the agent operates on the page the user is viewing; user initiates
  every action with an approval prompt (HITL)

## Interim distribution (before MV3)

- **Chrome Developer Mode**: users load `dist/zen-agentic-ai-<v>-chrome.zip`
  unpacked from chrome://extensions — fine for beta testers
- **Edge Add-ons**: accepts MV2 for now (see edge-addons.md)

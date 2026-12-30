# Chrome Web Store Submission

**Status: MV3 PORTED — ready for listing prep.** The manifest is now
`manifest_version: 3` (v0.3.0). Chrome rejects MV2 extensions for new listings;
this build satisfies the MV3 requirements below.

## MV3 migration — completed in v0.3.0

1. ✅ `manifest_version: 3`
2. ✅ `background.scripts` kept (Firefox/Zen MV3 supports the scripts key; Chrome
   accepts classic-SW scripts too). Service workers are non-persistent: the
   native port reconnects on demand, queued messages flush on connect, and the
   UI polls `ping` for connection state instead of relying on background push.
3. ✅ `sidebar_action` → `action` (toolbar button). On click the background opens
   the Zen sidebar via `browser.sidebarAction.open()` where available (Zen/Firefox),
   falling back to opening `sidebar.html` in a tab (Chrome).
4. ✅ `webRequest` permission removed. The in-worker NetworkMonitor is gone;
   the sidebar's network view now calls the native host's `list_network_requests`
   MCP tool.
5. ✅ `<all_urls>` moved to `host_permissions` (MV3 split). Still broad — see
   justification below; consider narrowing to `optional_host_permissions` if
   reviewers push back.
6. ✅ Remote code policy: all code is bundled (plain JS, no eval, no remote
   scripts).

## Remaining risks / review notes

- `connectNative` in a service worker: the port drops when the worker is
  terminated. Mitigated by on-demand reconnect + message queue, but long agent
  runs may need a periodic keepalive message if Chrome kills the worker mid-run.
- HITL confirmation (`agent_confirm_request`) uses `runtime.sendMessage` with a
  response channel; if the UI is closed the runner fails safe (denies).

## Submission checklist (MV3 build ready, v0.4.0)

- [ ] Developer account: https://chrome.google.com/webstore/devconsole ($5 one-time)
- [ ] Privacy policy URL (required)
- [ ] Single purpose description
- [ ] Permission justification text for each permission (see below)
- [x] **Store icon 128x128** — `store/assets/icon-128.png` (manifest includes `icons.icon-128`)
- [x] **Small promo tile 440x280** — `store/assets/promo-small-440x280.png`
- [x] **Marquee 1400x560** — `store/assets/promo-marquee-1400x560.png`
- [ ] Screenshots 1280x800 or 640x400 (1-5) — ⏳ pending capture in Zen Browser
- [ ] YouTube/video demo link is often requested for agentic/automation extensions
- [ ] Data safety form: no data collected, no selling, no processing beyond app function
      — but disclose localhost Ollama calls if applicable

## Permission justifications (draft)

- `activeTab`, `tabs`: read current tab URL/title for page analysis and agent tasks
- `storage`: save user settings and RAG preferences locally
- `nativeMessaging`: communicate with the local Rust native host (MCP server)
- `host_permissions: <all_urls>`: the agent operates on the page the user is
  viewing; user initiates every action with an approval prompt (HITL)

## Distribution

- **Chrome Developer Mode**: users load `dist/zen-agentic-ai-<v>-chrome.zip`
  unpacked from chrome://extensions — fine for beta testers
- **Edge Add-ons**: accepts MV3 (see edge-addons.md)
- **Firefox/AMO + Zen**: same MV3 manifest works (Firefox MV3 supported since
  Firefox 109; `browser_specific_settings.gecko` retained for the add-on ID)

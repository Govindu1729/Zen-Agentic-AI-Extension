# Store Distribution Guide

Artifacts are built with `python3 scripts/package_extension.py` into `dist/`:

| Artifact | Target | Notes |
|---|---|---|
| `zen-agentic-ai-<v>-firefox.xpi` | Firefox / Zen Browser | Unsigned self-distribution; AMO signs on upload |
| `zen-agentic-ai-<v>-chrome.zip` | Chrome Web Store | **MV3 migration required before listing** (see below) |
| `zen-agentic-ai-<v>-source.zip` | AMO source submission / reviewers | Same content, generic zip |

## Target marketplaces

1. **Firefox Add-ons (AMO)** — `store/firefox-amo.md` — primary, works today (MV2)
2. **Chrome Web Store** — `store/chrome-webstore.md` — needs MV3 port first
3. **Edge Add-ons** — `store/edge-addons.md` — Chrome-compatible, MV2 still accepted
4. **Zen Browser** — side-load the xpi; Zen is Firefox-based, no store review

## Prerequisites before any submission

- [ ] Privacy policy URL (required by all three stores) — template in `store/PRIVACY_POLICY.md`
- [ ] Support email / contact
- [ ] Screenshots (1280x800 or 640x400, at least 1; 3-5 recommended)
- [ ] Promo tile (1400x560 for AMO, 920x680 for CWS small promo)
- [ ] Icon 1280x800 or the 128px icon upscaled

## Known review risks (all stores)

- `<all_urls>` + native messaging: AMO accepts with justification ("page analysis and
  automation require broad host access; all processing is local"). Chrome will demand
  a video demo + single-purpose justification.
- Native host must be installed separately by the user (Rust binary). Stores do not
  bundle native components — the extension must degrade gracefully without it
  (currently shows "Native host not connected" in sidebar — verify this UX).
- Optional Ollama calls to `localhost:11434` must be disclosed in the privacy policy.

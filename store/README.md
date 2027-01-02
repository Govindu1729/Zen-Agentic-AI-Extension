# Store Distribution Guide

Artifacts are built with `python3 scripts/package_extension.py` into `dist/`:

| Artifact | Target | Notes |
|---|---|---|
| `zen-agentic-ai-<v>-firefox.xpi` | Firefox / Zen Browser | Unsigned self-distribution; AMO signs on upload |
| `zen-agentic-ai-<v>-chrome.zip` | Chrome Web Store | MV3 (since v0.3.0); listing prep in `store/chrome-webstore.md` |
| `zen-agentic-ai-<v>-source.zip` | AMO source submission / reviewers | Same content, generic zip |

## Target marketplaces

1. **Firefox Add-ons (AMO)** — `store/firefox-amo.md` — primary, MV3 build (v0.4.1)
2. **Chrome Web Store** — `store/chrome-webstore.md` — MV3 ready
3. **Edge Add-ons** — `store/edge-addons.md` — same zip as Chrome, MV3 ready
4. **Zen Browser** — side-load the xpi; Zen is Firefox-based, no store review

## Prerequisites before any submission

- [ ] Privacy policy URL (required by all three stores) — template in `store/PRIVACY_POLICY.md`
- [ ] Support email / contact
- [ ] Screenshots (1280x800 or 640x400, at least 1; 3-5 recommended) — ⏳ pending capture in Zen Browser
- [x] **Small promo tile** 440x280 — `store/assets/promo-small-440x280.png`
- [x] **Marquee** 1400x560 — `store/assets/promo-marquee-1400x560.png`
- [x] **Store icon** 128x128 (96px artwork + 16px padding) — `store/assets/icon-128.png`

Verified specs (developer.chrome.com/docs/webstore/images): icon 128x128 PNG in zip;
CWS promo images small 440x280, marquee 1400x560; images should avoid text and
work on light gray, half-size. AMO screenshots: 1280x800.

## Known review risks (all stores)

- `<all_urls>` + native messaging: AMO accepts with justification ("page analysis and
  automation require broad host access; all processing is local"). Chrome will demand
  a video demo + single-purpose justification.
- Native host must be installed separately by the user (Rust binary). Stores do not
  bundle native components — the extension must degrade gracefully without it
  (currently shows "Native host not connected" in sidebar — verify this UX).
- Optional Ollama calls to `localhost:11434` must be disclosed in the privacy policy.

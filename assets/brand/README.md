# Brand assets

Source SVGs and rendered PNGs for Zen Agentic AI. All assets are original
(project license, MIT) except the sidebar UI glyphs, which are Lucide icons
(ISC — see below).

## Files

| File | Purpose | Size |
|---|---|---|
| `logo-mark.svg` | Source mark, 128×128 canvas (96×96 artwork + 16px padding) | 128×128 |
| `readme-banner.svg` / `.png` | GitHub README banner | 1280×320 |
| `promo-small-440x280.svg` / `.png` | Chrome Web Store / Edge small promo tile | 440×280 |
| `promo-marquee-1400x560.svg` / `.png` | Chrome Web Store marquee | 1400×560 |

Rendered extension icons live in `webextension/icons/` (16, 32, 48, 96, 128).
Store-ready copies live in `store/assets/`.

## Palette

- Charcoal `#1a1d21`, deep background gradient `#232a3a → #0f1319`
- Off-white `#faf9f7`
- Accent gradient indigo `#5b6ef5` → teal `#2dd4bf`

## Regenerate (needs `rsvg-convert`)

```bash
for s in 16 32 48 96 128; do
  rsvg-convert -w $s -h $s assets/brand/logo-mark.svg -o webextension/icons/icon-$s.png
done
rsvg-convert -w 440 -h 280 assets/brand/promo-small-440x280.svg -o assets/brand/promo-small-440x280.png
rsvg-convert -w 1400 -h 560 assets/brand/promo-marquee-1400x560.svg -o assets/brand/promo-marquee-1400x560.png
rsvg-convert -w 1280 -h 320 assets/brand/readme-banner.svg -o assets/brand/readme-banner.png
cp assets/brand/promo-*.png webextension/icons/icon-128.png store/assets/
```

## Sidebar UI icons

`webextension/src/ui-icons.js` inlines 17 Lucide glyphs (v1.97.0, ISC license,
https://lucide.dev) into the sidebar. No remote assets are fetched at runtime;
the sidebar works offline and under MV3 CSP.

Icons used: `camera`, `globe`, `bar-chart-3`, `monitor`,
`mouse-pointer-click`, `keyboard`, `link`, `shield`, `message-square`,
`circle-dot`, `flask-conical`, `scan-search`, `circle`, `square`, `scan`,
`download`, `upload`, `trash-2`.

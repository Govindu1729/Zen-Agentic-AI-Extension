# Microsoft Edge Add-ons Submission

**Status: can submit today with the current MV2 build** (Edge still accepts MV2;
Google's MV3 deadline does not apply, but plan the MV3 port to keep one codebase).

## Account

1. https://partner.microsoft.com/dashboard (free Microsoft account)
2. $19 one-time registration fee (or free via Microsoft for Startups)

## Upload

1. Dashboard → "Create a new extension"
2. Package: `dist/zen-agentic-ai-<v>-chrome.zip`
3. Edge also supports Chrome Web Store import: if you later publish on CWS,
   Edge can auto-import ("Get this extension from the Chrome Web Store").

## Listing

Same copy as Chrome Web Store doc (chrome-webstore.md), with these notes:

- Category: "Tools" or "Productivity"
- Age rating: Everyone
- Privacy policy URL: required
- Permission justifications: same drafts as chrome-webstore.md

## Notes

- Edge accepts our `browser_specific_settings.gecko` key (ignored by Chromium).
- Native host manifest registration paths for Windows are already handled by
  `scripts/install-windows.ps1` — verify the Edge registry paths match
  (HKLM\Software\Microsoft\Edge\NativeMessagingHosts, not Chrome's).

/**
 * ui-icons.js — inline Lucide icon set for the sidebar UI.
 *
 * Lucide (https://lucide.dev) is ISC-licensed; glyph paths taken from
 * lucide-static v1.97.0. Icons are inlined as SVG rather than fetched so the
 * sidebar works offline and under MV3 CSP (no remote assets, no inline
 * scripts — only DOM nodes).
 *
 * Usage in HTML:  <span class="ui-icon" data-icon="camera"></span>
 * All [data-icon] elements are painted on load; call window.ZenIcons.paint()
 * after inserting new markup, or window.ZenIcons.set(el, 'square') to swap.
 */
(function () {
  'use strict';

  const SVG_OPEN =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"' +
    ' stroke="currentColor" stroke-width="2" stroke-linecap="round"' +
    ' stroke-linejoin="round" aria-hidden="true" focusable="false">';
  const SVG_CLOSE = '</svg>';

  const PATHS = {
    camera:
      '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z" />' +
      '<circle cx="12" cy="13" r="3" />',
    globe:
      '<circle cx="12" cy="12" r="10" />' +
      '<path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />' +
      '<path d="M2 12h20" />',
    'bar-chart-3':
      '<path d="M3 3v16a2 2 0 0 0 2 2h16" />' +
      '<path d="M18 17V9" />' +
      '<path d="M13 17V5" />' +
      '<path d="M8 17v-3" />',
    monitor:
      '<rect width="20" height="14" x="2" y="3" rx="2" />' +
      '<line x1="8" x2="16" y1="21" y2="21" />' +
      '<line x1="12" x2="12" y1="17" y2="21" />',
    'mouse-pointer-click':
      '<path d="M14 4.1 12 6" />' +
      '<path d="m5.1 8-2.9-.8" />' +
      '<path d="m6 12-1.9 2" />' +
      '<path d="M7.2 2.2 8 5.1" />' +
      '<path d="M9.037 9.69a.498.498 0 0 1 .653-.653l11 4.5a.5.5 0 0 1-.074.949l-4.349 1.041a1 1 0 0 0-.74.739l-1.04 4.35a.5.5 0 0 1-.95.074z" />',
    keyboard:
      '<path d="M10 8h.01" />' +
      '<path d="M12 12h.01" />' +
      '<path d="M14 8h.01" />' +
      '<path d="M16 12h.01" />' +
      '<path d="M18 8h.01" />' +
      '<path d="M6 8h.01" />' +
      '<path d="M7 16h10" />' +
      '<path d="M8 12h.01" />' +
      '<rect width="20" height="16" x="2" y="4" rx="2" />',
    link:
      '<path d="m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13" />' +
      '<path d="m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11" />' +
      '<path d="m9 15 6-6" />',
    shield:
      '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />',
    'message-square':
      '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z" />',
    'circle-dot':
      '<circle cx="12" cy="12" r="1" />' +
      '<circle cx="12" cy="12" r="10" />',
    'flask-conical':
      '<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" />' +
      '<path d="M6.453 15h11.094" />' +
      '<path d="M8.5 2h7" />',
    'scan-search':
      '<path d="M3 7V5a2 2 0 0 1 2-2h2" />' +
      '<path d="M17 3h2a2 2 0 0 1 2 2v2" />' +
      '<path d="M21 17v2a2 2 0 0 1-2 2h-2" />' +
      '<path d="M7 21H5a2 2 0 0 1-2-2v-2" />' +
      '<circle cx="12" cy="12" r="3" />' +
      '<path d="m16 16-1.9-1.9" />',
    circle: '<circle cx="12" cy="12" r="10" />',
    square: '<rect width="18" height="18" x="3" y="3" rx="2" />',
    scan:
      '<path d="M3 7V5a2 2 0 0 1 2-2h2" />' +
      '<path d="M17 3h2a2 2 0 0 1 2 2v2" />' +
      '<path d="M21 17v2a2 2 0 0 1-2 2h-2" />' +
      '<path d="M7 21H5a2 2 0 0 1-2-2v-2" />',
    download:
      '<path d="M12 15V3" />' +
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />' +
      '<path d="m7 10 5 5 5-5" />',
    upload:
      '<path d="M12 3v12" />' +
      '<path d="m17 8-5-5-5 5" />' +
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />',
    'trash-2':
      '<path d="M10 11v6" />' +
      '<path d="M14 11v6" />' +
      '<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />' +
      '<path d="M3 6h18" />' +
      '<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />',
  };

  function svgFor(name) {
    const inner = PATHS[name];
    return inner ? SVG_OPEN + inner + SVG_CLOSE : '';
  }

  /** Replace an element's content with the named icon. */
  function set(el, name) {
    if (!el) return;
    el.dataset.icon = name;
    el.innerHTML = svgFor(name);
  }

  /** Paint every [data-icon] inside root (default: document). */
  function paint(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-icon]').forEach((el) => {
      if (el.dataset.painted === '1') return;
      el.innerHTML = svgFor(el.dataset.icon);
      el.dataset.painted = '1';
    });
  }

  window.ZenIcons = { svg: svgFor, set, paint };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => paint());
  } else {
    paint();
  }
})();

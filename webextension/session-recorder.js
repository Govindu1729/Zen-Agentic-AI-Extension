/**
 * Session recorder content script — Zen Agentic AI (Phase 2.1)
 *
 * Records a browsable session for later export/replay:
 *   - user actions: clicks, input changes, scrolls, keyboard shortcuts
 *   - navigation: URL changes (SPA + full loads)
 *   - DOM mutations: batched summaries via MutationObserver (capped)
 *
 * Privacy: sessions stay local (browser.storage.local) unless the user
 * exports them. Password fields are never recorded; input values are
 * truncated. Mutation records contain counts + selector sketches, never
 * full DOM dumps.
 *
 * Started/stopped from the sidebar via background messages.
 */

(() => {
    if (window.__zenSessionRecorderLoaded) return;
    window.__zenSessionRecorderLoaded = true;

    const MAX_MUTATIONS = 500;      // cap per session
    const MAX_EVENTS = 2000;        // cap user-action events
    const FLUSH_INTERVAL_MS = 2000; // batch flush to background
    const VALUE_MAX = 60;           // truncate recorded input values

    let recording = false;
    let eventBuffer = [];
    let mutationCount = 0;
    let observer = null;
    let flushTimer = null;
    let lastUrl = location.href;
    let urlWatcher = null;

    // ------------------------------------------------------------ helpers

    function selectorFor(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return null;
        if (el.id) return `#${CSS.escape(el.id)}`;
        // Reuse the same path scheme as content.js UIDs (selector-compatible)
        const path = [];
        let current = el;
        while (current && current.nodeType === Node.ELEMENT_NODE && path.length < 5) {
            let sel = current.nodeName.toLowerCase();
            if (current.classList && current.classList.length) {
                sel += '.' + Array.from(current.classList).slice(0, 2).map(CSS.escape).join('.');
            }
            path.unshift(sel);
            current = current.parentElement;
        }
        return path.join(' > ');
    }

    function describeElement(el) {
        if (!el) return null;
        const tag = el.tagName ? el.tagName.toLowerCase() : String(el);
        const text = (el.textContent || '').trim().slice(0, 60);
        return { tag, id: el.id || null, text: text || null };
    }

    function isPasswordField(el) {
        return el && el.tagName === 'INPUT' && el.type === 'password';
    }

    function pushEvent(event) {
        if (!recording || eventBuffer.length + mutationCount > MAX_EVENTS) return;
        event.ts = Date.now();
        event.url = location.href;
        eventBuffer.push(event);
    }

    // ------------------------------------------------------------ listeners

    function onClick(e) {
        const el = e.target;
        pushEvent({
            type: 'click',
            selector: selectorFor(el),
            element: describeElement(el),
            x: e.clientX, y: e.clientY,
        });
    }

    function onInput(e) {
        const el = e.target;
        if (isPasswordField(el)) return; // never record password values
        pushEvent({
            type: 'input',
            selector: selectorFor(el),
            field: el.name || el.id || el.getAttribute('placeholder') || null,
            value: String(el.value ?? '').slice(0, VALUE_MAX),
        });
    }

    let scrollTimer = null;
    function onScroll() {
        if (scrollTimer) return; // throttle: at most one event per 500ms
        scrollTimer = setTimeout(() => { scrollTimer = null; }, 500);
        pushEvent({
            type: 'scroll',
            y: Math.round(window.scrollY),
            x: Math.round(window.scrollX),
        });
    }

    function onKeyDown(e) {
        // Record only notable keys (Enter, Escape, arrows, Tab) — not typing
        // (that is covered by input events).
        const notable = ['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
        if (!notable.includes(e.key)) return;
        const active = document.activeElement;
        if (active && isPasswordField(active)) return;
        pushEvent({
            type: 'key',
            key: e.key,
            target: active ? describeElement(active) : null,
        });
    }

    function onMutationBatch(mutations) {
        if (!recording) return;
        if (mutationCount >= MAX_MUTATIONS) return;
        mutationCount++;
        // Summarize: never store full node trees — counts + tag sketch.
        const added = mutations.filter((m) => m.addedNodes.length).length;
        const removed = mutations.filter((m) => m.removedNodes.length).length;
        const target = mutations[0] && mutations[0].target;
        pushEvent({
            type: 'dom_mutation',
            added,
            removed,
            target: target && target.nodeType === Node.ELEMENT_NODE
                ? target.nodeName.toLowerCase()
                : null,
        });
    }

    function checkUrlChange() {
        if (location.href !== lastUrl) {
            pushEvent({
                type: 'navigation',
                from: lastUrl,
                to: location.href,
            });
            lastUrl = location.href;
        }
    }

    // ------------------------------------------------------------ flush

    function flush() {
        if (!eventBuffer.length) return;
        const batch = eventBuffer.splice(0, eventBuffer.length);
        browser.runtime
            .sendMessage({ action: 'session_events', events: batch })
            .catch(() => {
                // Background unreachable (worker asleep / extension reloaded):
                // drop the batch rather than grow memory unbounded.
            });
    }

    // ------------------------------------------------------------ control

    function start() {
        if (recording) return { ok: true, already: true };
        recording = true;
        mutationCount = 0;
        lastUrl = location.href;

        document.addEventListener('click', onClick, true);
        document.addEventListener('input', onInput, true);
        document.addEventListener('change', onInput, true);
        document.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('scroll', onScroll, { passive: true, capture: true });

        observer = new MutationObserver((muts) => {
            // Chunk to keep the cap meaningful across long sessions.
            onMutationBatch(muts.slice(0, 20));
        });
        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: false,
            characterData: false,
        });

        urlWatcher = setInterval(checkUrlChange, 1000);
        flushTimer = setInterval(flush, FLUSH_INTERVAL_MS);

        pushEvent({ type: 'session_start', page: document.title });
        return { ok: true };
    }

    function stop() {
        if (!recording) return { ok: true, already: true };
        recording = false;
        flush(); // final flush

        document.removeEventListener('click', onClick, true);
        document.removeEventListener('input', onInput, true);
        document.removeEventListener('change', onInput, true);
        document.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('scroll', onScroll, { capture: true });
        if (observer) observer.disconnect();
        if (urlWatcher) clearInterval(urlWatcher);
        if (flushTimer) clearInterval(flushTimer);
        observer = null;
        urlWatcher = null;
        flushTimer = null;

        pushEvent({ type: 'session_end', page: document.title });
        return { ok: true };
    }

    // ------------------------------------------------------------ messages

    browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
        switch (message.action) {
            case 'session_recorder_start':
                sendResponse(start());
                break;
            case 'session_recorder_stop':
                sendResponse(stop());
                break;
            case 'session_recorder_status':
                sendResponse({
                    recording,
                    buffered: eventBuffer.length,
                    mutations: mutationCount,
                    url: location.href,
                });
                break;
            default:
                return undefined; // let other content-script handlers respond
        }
        return true;
    });
})();

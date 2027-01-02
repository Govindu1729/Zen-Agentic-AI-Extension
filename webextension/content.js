/**
 * Content script for Zen Agentic AI Extension
 *
 * Injected into web pages to:
 * - Extract page content for NLP processing
 * - Generate DOM snapshots with UIDs
 * - Listen for commands from background script
 */

console.log('[Zen Agentic Content] Loaded on:', window.location.href);

// Generate unique IDs for DOM elements
function generateElementUID(element) {
    const path = [];
    let current = element;

    while (current && current.nodeType === Node.ELEMENT_NODE) {
        let selector = current.nodeName.toLowerCase();

        if (current.id) {
            selector += `#${current.id}`;
            path.unshift(selector);
            break;
        } else {
            let sibling = current;
            let nth = 1;

            while (sibling.previousElementSibling) {
                sibling = sibling.previousElementSibling;
                if (sibling.nodeName === current.nodeName) nth++;
            }

            if (nth > 1 || current.nextElementSibling) {
                selector += `:nth-of-type(${nth})`;
            }
        }

        path.unshift(selector);
        current = current.parentNode;
    }

    return path.join(' > ');
}

// Extract visible text content from page
function extractPageText() {
    // Remove script, style, and hidden elements
    const clone = document.body.cloneNode(true);
    const removeSelectors = ['script', 'style', 'noscript', '[hidden]', '[aria-hidden="true"]'];

    removeSelectors.forEach(selector => {
        clone.querySelectorAll(selector).forEach(el => el.remove());
    });

    return clone.textContent.replace(/\s+/g, ' ').trim();
}

// Get interactive elements with UIDs
function getInteractiveElements() {
    const selectors = 'a, button, input, select, textarea, [role="button"], [onclick], [tabindex]:not([tabindex="-1"])';
    const elements = document.querySelectorAll(selectors);

    return Array.from(elements).map(el => ({
        uid: generateElementUID(el),
        tagName: el.tagName.toLowerCase(),
        id: el.id || null,
        className: el.className || null,
        text: el.textContent?.trim().substring(0, 100) || null,
        type: el.type || null,
        visible: isElementVisible(el)
    }));
}

// Check if element is visible
function isElementVisible(el) {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' &&
           style.visibility !== 'hidden' &&
           style.opacity !== '0' &&
           el.offsetWidth > 0 &&
           el.offsetHeight > 0;
}

// Create DOM snapshot
function createDOMSnapshot(maxDepth = 10) {
    return {
        url: window.location.href,
        title: document.title,
        timestamp: Date.now(),
        text: extractPageText(),
        interactiveElements: getInteractiveElements(),
        elementCount: document.getElementsByTagName('*').length
    };
}

// Listen for messages from background script
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('[Zen Agentic Content] Received:', message);

    switch (message.action) {
        case 'get_content':
            sendResponse({
                text: extractPageText(),
                url: window.location.href,
                title: document.title
            });
            break;

        case 'get_snapshot':
            sendResponse(createDOMSnapshot(message.maxDepth));
            break;

        case 'get_interactive_elements':
            sendResponse(getInteractiveElements());
            break;

        // -- Human-in-the-loop actions (routed from the sidebar via background) --
        // These run in the page context, which is the only place DOM interaction
        // is possible. The sidebar has already obtained user confirmation before
        // sending them.

        case 'click_element':
            handlePageClick(message.selector || message.uid)
                .then((result) => sendResponse(result))
                .catch((error) => sendResponse({ error: error.message }));
            break;

        case 'type_text':
            handlePageType(message.text, message.selector)
                .then((result) => sendResponse(result))
                .catch((error) => sendResponse({ error: error.message }));
            break;

        case 'navigate':
            handlePageNavigate(message.url)
                .then((result) => sendResponse(result))
                .catch((error) => sendResponse({ error: error.message }));
            break;

        // -- Agent-loop primitives (used by the background task runner) ----
        case 'agent_observe':
            sendResponse(agentObserve());
            break;


        case 'agent_click':
            handleAgentClick(message)
                .then((result) => sendResponse(result))
                .catch((error) => sendResponse({ error: error.message }));
            break;

        case 'agent_type':
            handleAgentType(message)
                .then((result) => sendResponse(result))
                .catch((error) => sendResponse({ error: error.message }));
            break;

        case 'agent_scroll':
            sendResponse(handleAgentScroll(message.direction, message.amount));
            break;

        case 'agent_form_scan':
            sendResponse(agentFormScan());
            break;

        default:
            sendResponse({ error: 'Unknown action' });
    }

    return true;
});

// ============================================================
// Page action implementations (confirmation happens in sidebar)
// ============================================================

/**
 * Resolve a target element from a CSS selector (or a UID path built by
 * generateElementUID, which is selector-compatible).
 */
function resolveElement(selector) {
    if (!selector) return null;
    // The inspector stamps picked elements with data-zen-uid; resolve those
    // first so UIDs handed to the agent loop work across reloads.
    const byUid = document.querySelector(`[data-zen-uid="${CSS.escape(String(selector))}"]`);
    if (byUid) return byUid;
    try {
        return document.querySelector(selector);
    } catch (_) {
        // Not a valid CSS selector - try escaping each segment.
        const parts = String(selector).split(/\s+/);
        for (const part of parts) {
            try {
                const el = document.querySelector(part);
                if (el) return el;
            } catch (_) { /* skip malformed segment */ }
        }
        return null;
    }
}

/** Click an element by selector. Falls back to a synthetic mouse event. */
async function handlePageClick(selector) {
    const el = resolveElement(selector);
    if (!el) {
        return { error: `No element matches selector: ${selector}` };
    }
    el.scrollIntoView({ block: 'center', behavior: 'instant' in window ? 'instant' : 'auto' });
    if (typeof el.click === 'function') {
        el.click();
    } else {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }
    return {
        clicked: true,
        selector,
        tagName: el.tagName.toLowerCase(),
        text: (el.textContent || '').trim().slice(0, 100),
    };
}

/**
 * Type text into the focused element, or into the element matching
 * `selector` when provided. Dispatches real input events so frameworks
 * (React/Vue) observe the change.
 */
async function handlePageType(text, selector) {
    const el = selector ? resolveElement(selector) : document.activeElement;
    if (!el || el === document.body) {
        return { error: 'No focused input element. Click into a field first, or pass a selector.' };
    }
    const tag = el.tagName.toLowerCase();
    const isField = tag === 'input' || tag === 'textarea' || el.isContentEditable;
    if (!isField) {
        return { error: `Element <${tag}> is not a text input.` };
    }

    if (el.isContentEditable) {
        el.focus();
        document.execCommand('insertText', false, text);
    } else {
        el.focus();
        // Set value natively, then fire events so listeners see the change.
        const setter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
        );
        if (tag === 'input' && setter && setter.set) {
            setter.set.call(el, text);
        } else {
            el.value = text;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { typed: true, selector: selector || 'activeElement', tagName: tag, length: (text || '').length };
}

/** Navigate the tab to a URL after validating the scheme. */
async function handlePageNavigate(url) {
    if (!url || typeof url !== 'string') {
        return { error: 'Missing URL' };
    }
    let parsed;
    try {
        parsed = new URL(url, window.location.href);
    } catch (_) {
        return { error: `Invalid URL: ${url}` };
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        return { error: `Refusing to navigate to non-web scheme: ${parsed.protocol}` };
    }
    window.location.href = parsed.href;
    return { navigating: true, url: parsed.href };
}

// ============================================================
// Agent-loop primitives
// ============================================================

/**
 * Compact page observation for agent planning: page identity, condensed
 * text, and interactive elements capped to keep messages small.
 */
function agentObserve() {
    const elements = getInteractiveElements()
        .filter((el) => el.visible)
        .slice(0, 60)
        .map((el) => ({
            uid: el.uid,
            tag: el.tagName,
            text: el.text,
            type: el.type || null,
        }));
    const text = extractPageText().slice(0, 3000);
    return {
        url: window.location.href,
        title: document.title,
        text,
        elements,
        elementCount: elements.length,
    };
}

/**
 * Resolve an element for the agent loop. Accepts the UID produced by
 * generateElementUID (selector-compatible) or a plain CSS selector.
 */
function resolveAgentElement(uidOrSelector) {
    if (!uidOrSelector) return null;
    const el = resolveElement(String(uidOrSelector));
    if (el) return el;
    // Last resort: match by visible text (case-insensitive, trimmed).
    const needle = String(uidOrSelector).trim().toLowerCase();
    if (!needle) return null;
    const candidates = document.querySelectorAll(
        'a, button, input[type="submit"], input[type="button"], [role="button"], [role="link"], [role="tab"], label, summary'
    );
    for (const cand of candidates) {
        const label = (cand.textContent || '').trim().toLowerCase();
        if (label && label.includes(needle)) return cand;
    }
    return null;
}

/** Click by UID/selector/text. Returns what was actually clicked. */
async function handleAgentClick(message) {
    const el = resolveAgentElement(message.uid || message.selector || message.text);
    if (!el) {
        return { error: `No clickable element matched: ${message.uid || message.selector || message.text}` };
    }
    el.scrollIntoView({ block: 'center', behavior: 'auto' });
    if (typeof el.click === 'function') {
        el.click();
    } else {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }
    return {
        clicked: true,
        matched: (message.uid || message.selector || message.text || '').slice(0, 80),
        tagName: el.tagName.toLowerCase(),
        text: (el.textContent || '').trim().slice(0, 100),
    };
}

/**
 * Type into an input. Resolution order: explicit uid/selector, then the
 * first visible field whose placeholder/label/name contains `field`,
 * then the focused element.
 */
async function handleAgentType(message) {
    const text = String(message.text ?? '');
    let el = null;

    if (message.uid || message.selector) {
        el = resolveAgentElement(message.uid || message.selector);
    }

    if (!el && message.field) {
        const needle = String(message.field).trim().toLowerCase();
        const fields = document.querySelectorAll('input, textarea, [contenteditable="true"]');
        for (const cand of fields) {
            if (!isElementVisible(cand)) continue;
            const placeholder = (cand.getAttribute('placeholder') || '').toLowerCase();
            const name = (cand.getAttribute('name') || '').toLowerCase();
            const aria = (cand.getAttribute('aria-label') || '').toLowerCase();
            let labelText = '';
            if (cand.id) {
                const lab = document.querySelector(`label[for="${CSS.escape(cand.id)}"]`);
                if (lab) labelText = (lab.textContent || '').toLowerCase();
            }
            if ([placeholder, name, aria, labelText].some((s) => s && s.includes(needle))) {
                el = cand;
                break;
            }
        }
    }

    if (!el) {
        el = document.activeElement;
        if (!el || el === document.body) el = null;
    }

    if (!el) {
        return { error: message.field
            ? `No visible input field matches "${message.field}".`
            : 'No input field targeted and nothing focused.' };
    }

    // Reuse the validated typing implementation.
    return handlePageType(text, el === document.activeElement && !message.uid && !message.selector ? null : (message.uid || message.selector || null));
}

/** Scroll the page by a fraction of the viewport. */
function handleAgentScroll(direction, amount) {
    const delta = (Number(amount) || 1) * window.innerHeight * 0.8;
    const up = direction === 'up' || direction === 'top';
    window.scrollBy({ top: up ? -delta : delta, behavior: 'smooth' });
    return { scrolled: direction || 'down', amount: Number(amount) || 1 };
}

/**
 * Scan the page for form fields and return a structured field list.
 * Each field includes: uid, type, name, id, placeholder, label, required, value.
 */
function agentFormScan() {
    const fields = document.querySelectorAll('input, textarea, select');
    const result = [];

    for (const el of fields) {
        if (!isElementVisible(el)) continue;

        const tagName = el.tagName.toLowerCase();
        const type = el.type || (tagName === 'textarea' ? 'textarea' : tagName === 'select' ? 'select' : 'text');
        const name = el.name || el.getAttribute('name') || null;
        const id = el.id || null;
        const placeholder = el.placeholder || null;
        const required = el.required || false;
        const value = el.value || null;

        // Try to find the associated label
        let label = null;
        if (id) {
            const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
            if (lab) label = lab.textContent?.trim() || null;
        }
        // Fallback: check for aria-label or aria-labelledby
        if (!label) {
            label = el.getAttribute('aria-label') || null;
            if (!label && el.hasAttribute('aria-labelledby')) {
                const labelId = el.getAttribute('aria-labelledby');
                const labelEl = document.getElementById(labelId);
                if (labelEl) label = labelEl.textContent?.trim() || null;
            }
        }

        result.push({
            uid: generateElementUID(el),
            type,
            name,
            id,
            placeholder,
            label,
            required,
            value,
            tagName
        });
    }

    return {
        url: window.location.href,
        title: document.title,
        fieldCount: result.length,
        fields: result
    };
}

// Notify background script that content script is ready
browser.runtime.sendMessage({
    action: 'content_script_loaded',
    url: window.location.href
}).catch(() => {
    // Background script might not be ready yet
    console.log('[Zen Agentic Content] Will retry connection');
});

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

// Notify background script that content script is ready
browser.runtime.sendMessage({
    action: 'content_script_loaded',
    url: window.location.href
}).catch(() => {
    // Background script might not be ready yet
    console.log('[Zen Agentic Content] Will retry connection');
});

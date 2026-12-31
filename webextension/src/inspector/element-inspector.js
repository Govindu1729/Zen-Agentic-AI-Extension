/**
 * Visual Element Inspector - Content Script
 * 
 * Injects a hover overlay on the page that highlights elements with UIDs,
 * shows element info on hover, and enables click-to-inspect.
 * Communicates with sidebar via background script.
 */

(function() {
    'use strict';

    // State
    let isActive = false;
    let highlightedElement = null;
    let overlay = null;
    let infoBox = null;
    let uidCounter = 0;
    const elementUidMap = new WeakMap();
    const uidElementMap = new Map();

    // Generate unique ID for element
    function generateUid(element) {
        if (elementUidMap.has(element)) {
            return elementUidMap.get(element);
        }
        const uid = `zen-${++uidCounter}-${Math.random().toString(36).slice(2, 8)}`;
        elementUidMap.set(element, uid);
        uidElementMap.set(uid, element);
        return uid;
    }

    // Get or create overlay element
    function getOverlay() {
        if (overlay) return overlay;
        
        overlay = document.createElement('div');
        overlay.id = 'zen-inspector-overlay';
        overlay.style.cssText = `
            position: fixed;
            pointer-events: none;
            z-index: 2147483647;
            border: 2px solid #5b6ef5;
            background: rgba(91, 110, 245, 0.1);
            border-radius: 4px;
            transition: all 0.1s ease;
            display: none;
        `;
        document.documentElement.appendChild(overlay);
        return overlay;
    }

    // Get or create info box
    function getInfoBox() {
        if (infoBox) return infoBox;
        
        infoBox = document.createElement('div');
        infoBox.id = 'zen-inspector-info';
        infoBox.style.cssText = `
            position: fixed;
            z-index: 2147483648;
            background: #1a1d21;
            color: #e0e0e0;
            padding: 12px 16px;
            border-radius: 8px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', monospace;
            font-size: 12px;
            line-height: 1.5;
            max-width: 320px;
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
            pointer-events: none;
            display: none;
        `;
        document.documentElement.appendChild(infoBox);
        return infoBox;
    }

    // Get element selector (best effort)
    function getSelector(element) {
        if (element.id) {
            return `#${element.id}`;
        }
        
        let path = [];
        let current = element;
        
        while (current && current !== document.body) {
            let selector = current.tagName.toLowerCase();
            
            if (current.className && typeof current.className === 'string') {
                const classes = current.className.trim().split(/\s+/).filter(c => c && !c.startsWith('zen-'));
                if (classes.length > 0) {
                    selector += '.' + classes.join('.');
                }
            }
            
            // Add nth-child if needed
            const parent = current.parentElement;
            if (parent) {
                const siblings = Array.from(parent.children).filter(el => el.tagName === current.tagName);
                if (siblings.length > 1) {
                    const index = siblings.indexOf(current) + 1;
                    selector += `:nth-of-type(${index})`;
                }
            }
            
            path.unshift(selector);
            current = parent;
            
            if (path.length > 5) break; // Limit depth
        }
        
        return path.join(' > ');
    }

    // Get XPath
    function getXPath(element) {
        if (element.id) {
            return `//*[@id="${element.id}"]`;
        }
        
        const paths = [];
        for (; element && element.nodeType === Node.ELEMENT_NODE; element = element.parentNode) {
            let index = 0;
            for (let sibling = element.previousSibling; sibling; sibling = sibling.previousSibling) {
                if (sibling.nodeType === Node.ELEMENT_NODE && sibling.tagName === element.tagName) {
                    index++;
                }
            }
            const tagName = element.tagName.toLowerCase();
            const pathIndex = index ? `[${index + 1}]` : '';
            paths.unshift(tagName + pathIndex);
            if (element.id) break;
        }
        return '/' + paths.join('/');
    }

    // Get computed styles (key ones)
    function getKeyStyles(element) {
        const computed = window.getComputedStyle(element);
        const important = [
            'display', 'position', 'width', 'height', 'max-width', 'max-height',
            'margin', 'padding', 'color', 'background-color', 'font-size',
            'font-weight', 'font-family', 'flex', 'grid', 'gap',
            'z-index', 'opacity', 'visibility', 'overflow'
        ];
        
        const styles = {};
        important.forEach(prop => {
            const value = computed.getPropertyValue(prop);
            if (value && value !== '0px' && value !== 'none' && value !== 'normal' && value !== 'auto' && value !== 'visible') {
                styles[prop] = value;
            }
        });
        return styles;
    }

    // Get accessibility info
    function getA11yInfo(element) {
        const info = {};
        
        // Role
        const role = element.getAttribute('role') || 
                    (element.tagName === 'A' ? 'link' :
                     element.tagName === 'BUTTON' ? 'button' :
                     element.tagName === 'INPUT' ? 'textbox' :
                     element.tagName === 'SELECT' ? 'combobox' :
                     element.tagName === 'IMG' ? 'image' : null);
        if (role) info.role = role;
        
        // Label
        const label = element.getAttribute('aria-label') ||
                     element.getAttribute('title') ||
                     (element.tagName === 'IMG' ? element.alt : null) ||
                     (element.textContent ? element.textContent.trim().slice(0, 50) : null);
        if (label) info.label = label;
        
        // States
        const states = [];
        if (element.hasAttribute('aria-expanded')) states.push(`expanded=${element.getAttribute('aria-expanded')}`);
        if (element.hasAttribute('aria-selected')) states.push(`selected=${element.getAttribute('aria-selected')}`);
        if (element.hasAttribute('aria-disabled')) states.push(`disabled=${element.getAttribute('aria-disabled')}`);
        if (element.hasAttribute('aria-hidden')) states.push(`hidden=${element.getAttribute('aria-hidden')}`);
        if (element.hasAttribute('disabled')) states.push('disabled');
        if (element.hasAttribute('required')) states.push('required');
        if (element.hasAttribute('readonly')) states.push('readonly');
        if (states.length > 0) info.states = states;
        
        return info;
    }

    // Get element info for display
    function getElementInfo(element) {
        const rect = element.getBoundingClientRect();
        const uid = generateUid(element);
        
        return {
            uid,
            tagName: element.tagName.toLowerCase(),
            id: element.id || null,
            classes: element.className && typeof element.className === 'string' 
                ? element.className.trim().split(/\s+/).filter(c => c && !c.startsWith('zen-'))
                : [],
            selector: getSelector(element),
            xpath: getXPath(element),
            boundingBox: {
                x: Math.round(rect.x),
                y: Math.round(rect.y),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
                top: Math.round(rect.top),
                left: Math.round(rect.left),
                bottom: Math.round(rect.bottom),
                right: Math.round(rect.right)
            },
            isVisible: rect.width > 0 && rect.height > 0 && 
                       window.getComputedStyle(element).visibility !== 'hidden' &&
                       window.getComputedStyle(element).display !== 'none',
            isInteractive: ['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL'].includes(element.tagName) ||
                          element.hasAttribute('onclick') ||
                          element.hasAttribute('role') ||
                          window.getComputedStyle(element).cursor === 'pointer',
            textContent: element.textContent ? element.textContent.trim().slice(0, 200) : null,
            styles: getKeyStyles(element),
            a11y: getA11yInfo(element),
            attributes: Array.from(element.attributes).reduce((acc, attr) => {
                if (!attr.name.startsWith('data-zen')) {
                    acc[attr.name] = attr.value;
                }
                return acc;
            }, {})
        };
    }

    // Format info for display
    function formatInfoBox(info) {
        const lines = [];
        lines.push(`<strong>UID:</strong> <code style="color:#81c784">${info.uid}</code>`);
        lines.push(`<strong>Tag:</strong> <code>${info.tagName}</code>`);
        
        if (info.id) {
            lines.push(`<strong>ID:</strong> <code style="color:#ffd54f">#${info.id}</code>`);
        }
        
        if (info.classes.length > 0) {
            lines.push(`<strong>Classes:</strong> <code style="color:#64b5f6">${info.classes.map(c => '.' + c).join(' ')}</code>`);
        }
        
        lines.push(`<strong>Selector:</strong> <code style="color:#ce93d8; font-size:11px">${info.selector}</code>`);
        
        const box = info.boundingBox;
        lines.push(`<strong>Box:</strong> ${box.width}×${box.height} @ (${box.x}, ${box.y})`);
        
        if (info.textContent) {
            lines.push(`<strong>Text:</strong> "${info.textContent.slice(0, 80)}${info.textContent.length > 80 ? '...' : ''}"`);
        }
        
        if (Object.keys(info.styles).length > 0) {
            lines.push(`<strong>Styles:</strong>`);
            for (const [prop, val] of Object.entries(info.styles).slice(0, 6)) {
                lines.push(`  <code style="color:#a5d6a7">${prop}</code>: ${val}`);
            }
        }
        
        if (Object.keys(info.a11y).length > 0) {
            lines.push(`<strong>a11y:</strong>`);
            for (const [key, val] of Object.entries(info.a11y)) {
                lines.push(`  <code style="color:#ffb74d">${key}</code>: ${val}`);
            }
        }
        
        lines.push(`<hr style="margin:8px 0; border-color:#444">`);
        lines.push(`<span style="color:#888; font-size:11px">Click to inspect in sidebar →</span>`);
        
        return lines.join('<br>');
    }

    // Update overlay position. The overlay is position:fixed, so it must use
    // viewport coordinates (no scroll offset) — otherwise it drifts off the
    // element as soon as the page scrolls.
    function updateOverlay(element) {
        const o = getOverlay();
        const rect = element.getBoundingClientRect();
        
        o.style.left = `${rect.left}px`;
        o.style.top = `${rect.top}px`;
        o.style.width = `${rect.width}px`;
        o.style.height = `${rect.height}px`;
        o.style.display = 'block';
    }

    // Update info box position
    function updateInfoBox(element, mouseX, mouseY) {
        const i = getInfoBox();
        const info = getElementInfo(element);
        i.innerHTML = formatInfoBox(info);
        
        // Position near mouse, but keep on screen
        let left = mouseX + 20;
        let top = mouseY + 20;
        
        const iRect = i.getBoundingClientRect();
        if (left + iRect.width > window.innerWidth) {
            left = mouseX - iRect.width - 20;
        }
        if (top + iRect.height > window.innerHeight) {
            top = mouseY - iRect.height - 20;
        }
        
        i.style.left = `${left}px`;
        i.style.top = `${top}px`;
        i.style.display = 'block';
    }

    // True for our own overlay/info nodes (and any children) so hover picks
    // never highlight the inspector itself.
    function isInspectorNode(el) {
        return Boolean(el && el.closest && el.closest('#zen-inspector-overlay, #zen-inspector-info'));
    }

    // Mouse move handler
    function onMouseMove(e) {
        if (!isActive) return;
        
        const x = e.clientX;
        const y = e.clientY;
        
        // The overlay/info box are pointer-events:none, so elementFromPoint
        // already skips them; no need to toggle visibility.
        const element = document.elementFromPoint(x, y);
        
        if (element && !isInspectorNode(element) && element !== highlightedElement) {
            highlightedElement = element;
            updateOverlay(element);
            updateInfoBox(element, x, y);
        }
    }

    // Click handler - send to sidebar for detailed inspection
    function onClick(e) {
        if (!isActive || !highlightedElement) return;
        
        e.preventDefault();
        e.stopPropagation();
        
        const info = getElementInfo(highlightedElement);

        // Stamp a stable data attribute so the sidebar (or agent) can resolve
        // the same element back via get_element_by_uid.
        highlightedElement.setAttribute('data-zen-uid', info.uid);

        // Send to background script to forward to sidebar
        browser.runtime.sendMessage({
            action: 'element_inspected',
            element: info,
            url: window.location.href,
            title: document.title
        });
        
        // Visual feedback
        const o = getOverlay();
        o.style.borderColor = '#2dd4bf';
        o.style.background = 'rgba(45, 212, 191, 0.2)';
        setTimeout(() => {
            o.style.borderColor = '#5b6ef5';
            o.style.background = 'rgba(91, 110, 245, 0.1)';
        }, 200);
    }

    // Keyboard handler - ESC to deactivate
    function onKeyDown(e) {
        if (e.key === 'Escape' && isActive) {
            deactivate();
        }
    }

    // Keep overlay + info box aligned with the page while scrolling/resizing.
    let repositionTimer = null;
    function repositionSoon() {
        if (!isActive) return;
        clearTimeout(repositionTimer);
        repositionTimer = setTimeout(() => {
            if (highlightedElement && document.contains(highlightedElement)) {
                updateOverlay(highlightedElement);
            } else {
                const o = getOverlay();
                if (o) o.style.display = 'none';
            }
        }, 50);
    }

    // Activate inspector
    function activate() {
        if (isActive) return;
        isActive = true;
        
        document.addEventListener('mousemove', onMouseMove, true);
        document.addEventListener('click', onClick, true);
        document.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('scroll', repositionSoon, true);
        window.addEventListener('resize', repositionSoon);
        
        // Notify background
        browser.runtime.sendMessage({ action: 'inspector_activated' });
        
        console.log('[Zen Inspector] Activated');
    }

    // Deactivate inspector
    function deactivate() {
        if (!isActive) return;
        isActive = false;
        
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('scroll', repositionSoon, true);
        window.removeEventListener('resize', repositionSoon);
        clearTimeout(repositionTimer);
        
        const o = getOverlay();
        const i = getInfoBox();
        if (o) o.style.display = 'none';
        if (i) i.style.display = 'none';
        
        highlightedElement = null;
        
        // Notify background
        browser.runtime.sendMessage({ action: 'inspector_deactivated' });
        
        console.log('[Zen Inspector] Deactivated');
    }

    // Toggle inspector
    function toggle() {
        if (isActive) {
            deactivate();
        } else {
            activate();
        }
    }

    // Listen for messages from background
    browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
        switch (message.action) {
            case 'toggle_inspector':
                toggle();
                sendResponse({ active: isActive });
                break;
            case 'activate_inspector':
                activate();
                sendResponse({ active: true });
                break;
            case 'deactivate_inspector':
                deactivate();
                sendResponse({ active: false });
                break;
            case 'get_inspector_state':
                sendResponse({ active: isActive });
                break;
            case 'get_element_by_uid': {
                const element = uidElementMap.get(message.uid)
                    || (message.uid && document.querySelector(`[data-zen-uid="${CSS.escape(message.uid)}"]`));
                if (element) {
                    sendResponse({ element: getElementInfo(element) });
                } else {
                    sendResponse({ error: 'Element not found' });
                }
                break;
            }
        }
        return true;
    });

    // Clean up on unload
    window.addEventListener('beforeunload', () => {
        deactivate();
        if (overlay) overlay.remove();
        if (infoBox) infoBox.remove();
    });

    // Expose for debugging
    window.__zenInspector = {
        activate,
        deactivate,
        toggle,
        getElementInfo,
        getElementByUid: (uid) => uidElementMap.get(uid)
    };

})();
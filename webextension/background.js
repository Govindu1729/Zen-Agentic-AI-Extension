/**
 * Background service worker for Zen Agentic AI Extension (Manifest V3)
 *
 * Handles:
 * - Native messaging connection to Rust host
 * - Message routing between sidebar/popup and native host
 * - Page-context snapshots (content script) as DOM fallback
 * - Agent task execution loop (local, no cloud LLM)
 *
 * MV3 notes:
 * - No persistent DOM/network observers here (service workers can be
 *   terminated at any time). Network history is served by the native host's
 *   `list_network_requests` tool; snapshots prefer the content script.
 * - The native port and pending-request state live in memory; if the worker
 *   is terminated, the next message reconnects on demand.
 */

// Native messaging port
let nativePort = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;

// Guard against opening multiple ports when connect is requested repeatedly
let connecting = false;

// Message queue for when native host is not connected
const messageQueue = [];

// Connected state
let isConnected = false;

// Pending request/response map: id -> {resolve, reject, timer}
const pendingRequests = new Map();
const NATIVE_TIMEOUT_MS = 15000;

/**
 * Connect to the native messaging host
 */
function connectToNativeHost() {
    // Already have a live port, or a connect is in flight: do nothing. This
    // prevents several concurrent ports (and the repeated "Connected"
    // messages) when connect is triggered from more than one place.
    if (nativePort || connecting) {
        return;
    }
    connecting = true;

    try {
        console.log('[Zen Agentic] Connecting to native host...');

        nativePort = browser.runtime.connectNative('zen_agentic_native');
        nativePort.onMessage.addListener((response) => {
            console.log('[Zen Agentic] Received from native:', response);

            // Resolve a pending request if this message carries its id
            if (response && response.id && pendingRequests.has(response.id)) {
                const pending = pendingRequests.get(response.id);
                clearTimeout(pending.timer);
                pendingRequests.delete(response.id);
                if (response.error) {
                    pending.reject(new Error(response.error.message || 'Native error'));
                } else {
                    pending.resolve(response.result !== undefined ? response.result : response);
                }
                return;
            }

            // Unsolicited native messages: nothing to route in MV3 (no
            // persistent UI handle); log for debugging.
            console.log('[Zen Agentic] Unsolicited native message:', response);
        });

        nativePort.onDisconnect.addListener(() => {
            console.log('[Zen Agentic] Disconnected from native host');
            isConnected = false;
            nativePort = null;
            connecting = false;

            // Fail any in-flight requests so callers do not hang
            for (const [id, pending] of pendingRequests.entries()) {
                clearTimeout(pending.timer);
                pending.reject(new Error('Native host disconnected'));
                pendingRequests.delete(id);
            }

            // Attempt reconnection
            if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
                reconnectAttempts++;
                console.log(`[Zen Agentic] Reconnecting... attempt ${reconnectAttempts}`);
                setTimeout(connectToNativeHost, 2000 * reconnectAttempts);
            } else {
                console.error('[Zen Agentic] Max reconnection attempts reached');
            }
        });

        isConnected = true;
        connecting = false;
        reconnectAttempts = 0;
        console.log('[Zen Agentic] Connected to native host');

        // Flush queued messages now that the port is live
        flushMessageQueue();

    } catch (error) {
        connecting = false;
        console.error('[Zen Agentic] Failed to connect to native host:', error);
        isConnected = false;
        // No sidebar push: MV3 service workers have no sidebar handle.
        // The UI polls `ping` for connection status.
    }
}

/**
 * Send message to native host
 */
function sendToNative(message) {
    if (!isConnected || !nativePort) {
        console.warn('[Zen Agentic] Not connected, attempting connect and queuing message');
        connectToNativeHost();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                const idx = messageQueue.indexOf(entry);
                if (idx !== -1) messageQueue.splice(idx, 1);
                reject(new Error('Not connected to native host'));
            }, NATIVE_TIMEOUT_MS);
            const entry = { message, resolve, reject, timer };
            messageQueue.push(entry);
        });
    }

    if (!message.id) {
        message.id = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }

    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            pendingRequests.delete(message.id);
            reject(new Error(`Native request timed out: ${message.method || message.id}`));
        }, NATIVE_TIMEOUT_MS);

        pendingRequests.set(message.id, { resolve, reject, timer });

        try {
            nativePort.postMessage(message);
        } catch (error) {
            clearTimeout(timer);
            pendingRequests.delete(message.id);
            console.error('[Zen Agentic] Failed to send to native host:', error);
            isConnected = false;
            reject(error);
        }
    });
}

// Flush queued messages once connected (called from connectToNativeHost success path)
function flushMessageQueue() {
    while (messageQueue.length > 0 && isConnected) {
        const entry = messageQueue.shift();
        clearTimeout(entry.timer);
        sendToNative(entry.message)
            .then(entry.resolve)
            .catch(entry.reject);
    }
}

/** Query the active tab (MV3: tabs permission + host_permissions). */
function getActiveTab() {
    return browser.tabs
        .query({ active: true, currentWindow: true })
        .then((tabs) => {
            if (!tabs.length) throw new Error('No active tab');
            return tabs[0];
        });
}

/**
 * Build a dom_state object from the active tab's content script so that
 * DOM-dependent MCP tools (take_snapshot, extract_page_content, get_tab_info,
 * find_element, …) have live page data. The native host itself has no DOM
 * access, so the extension must inject it. Best-effort: browser-internal
 * pages (about:, chrome:) have no content script — tools then see empty
 * state, same as before.
 */
function buildDomState() {
    return getActiveTab()
        .then((tab) => browser.tabs.sendMessage(tab.id, { action: 'get_snapshot' }))
        .then((snap) => ({
            url: snap.url || null,
            title: snap.title || null,
            text_content: snap.text || '',
            elements: snap.interactiveElements || [],
            element_count: snap.elementCount || 0,
        }))
        .catch(() => ({}));
}

// ============================================================
// Session recording (Phase 2.1)
//
// The content-script recorder (session-recorder.js) batches user actions,
// navigation, and DOM-mutation summaries to the background. Batches are
// accumulated in memory and mirrored to browser.storage.local so a service
// worker restart does not lose the session. Export produces a portable
// .zen-session JSON file; replay steps through recorded events with
// AI-assisted commentary (optional local Ollama planning).
// ============================================================

const SESSION_STORAGE_KEY = '***';
const SESSION_PERSIST_THROTTLE_MS = 3000;

let activeSession = null; // { id, startedAt, meta, events[] } | null
let sessionPersistTimer = null;

function persistActiveSession() {
    if (!activeSession) return;
    if (sessionPersistTimer) return; // throttled
    sessionPersistTimer = setTimeout(() => {
        sessionPersistTimer = null;
        browser.storage.local
            .set({ [SESSION_STORAGE_KEY]: activeSession })
            .catch(() => { /* storage full or unavailable: keep in-memory copy */ });
    }, SESSION_PERSIST_THROTTLE_MS);
}

function sessionStart(meta = {}) {
    activeSession = {
        id: `zen_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        format: 'zen-session',
        formatVersion: 1,
        startedAt: new Date().toISOString(),
        meta: {
            userAgent: navigator.userAgent,
            platform: navigator.platform || null,
            note: meta.note || null,
        },
        events: [],
    };
    persistActiveSession();
    return activeSession;
}

function sessionAppend(events, tab) {
    if (!activeSession) {
        // Events arrived without a start (worker restarted mid-session):
        // recreate a minimal session so nothing is dropped.
        sessionStart({ note: 'recovered after worker restart' });
    }
    for (const ev of events) {
        if (activeSession.events.length >= 5000) break; // hard cap
        activeSession.events.push({ ...ev, tab: tab && tab.id });
    }
    persistActiveSession();
}

function sessionStop() {
    if (!activeSession) return null;
    const session = activeSession;
    session.endedAt = new Date().toISOString();
    session.eventCount = session.events.length;
    activeSession = null;
    if (sessionPersistTimer) { clearTimeout(sessionPersistTimer); sessionPersistTimer = null; }
    browser.storage.local.set({ [SESSION_STORAGE_KEY]: session }).catch(() => {});
    return session;
}

/**
 * Message handler from sidebar/content scripts
 */
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('[Zen Agentic] Received message:', message);

    switch (message.action) {
        case 'ping':
            sendResponse({ pong: true, connected: isConnected });
            break;

        case 'connect_native':
            connectToNativeHost();
            sendResponse({ status: 'connecting' });
            break;

        case 'disconnect_native':
            if (nativePort) {
                nativePort.disconnect();
            }
            sendResponse({ status: 'disconnected' });
            break;

        case 'send_to_native': {
            const data = message.data || {};
            // Inject live page context for MCP tool calls so DOM-dependent
            // tools work; the native host has no DOM access of its own.
            if (data.method === 'call_mcp_tool') {
                buildDomState()
                    .then((domState) => sendToNative({ ...data, dom_state: domState }))
                    .then((result) => sendResponse({ success: true, result }))
                    .catch((error) => sendResponse({ success: false, error: error.message }));
            } else {
                sendToNative(data)
                    .then((result) => sendResponse({ success: true, result }))
                    .catch((error) => sendResponse({ success: false, error: error.message }));
            }
            return true; // Keep channel open for async response
        }

        case 'get_page_text':
            getActiveTab()
                .then((tab) => browser.tabs.sendMessage(tab.id, { action: 'get_content' }))
                .then((content) => sendResponse(content))
                .catch((error) => sendResponse({ error: error.message }));
            return true;

        case 'get_dom_snapshot':
            getActiveTab()
                .then((tab) => browser.tabs.sendMessage(tab.id, { action: 'get_snapshot' }))
                .then((snapshot) => sendResponse(snapshot))
                .catch((error) => sendResponse({ error: error.message }));
            return true;

        case 'get_network_requests':
            // MV3 removed blocking webRequest from extensions, and nothing
            // currently feeds the native host's network log. Report this
            // honestly instead of returning a silently-empty list.
            sendResponse({
                error: 'Network monitoring is unavailable in Manifest V3. '
                     + 'Use the browser DevTools Network panel, or the native '
                     + 'host list_network_requests tool once a feed is wired up.',
            });
            break;

        // -- Session recording (Phase 2.1) --------------------------------
        case 'session_events':
            // Batched events from the content-script recorder.
            sessionAppend(message.events || [], sender.tab);
            sendResponse({ ok: true, buffered: activeSession ? activeSession.events.length : 0 });
            break;

        case 'session_start':
            getActiveTab()
                .then((tab) => {
                    const session = sessionStart(message.meta || {});
                    return browser.tabs
                        .sendMessage(tab.id, { action: 'session_recorder_start' })
                        .then(() => ({ ...session, recordingUrl: tab.url }));
                })
                .then((resp) => sendResponse({ success: true, session: { id: resp.id, startedAt: resp.startedAt, recordingUrl: resp.recordingUrl } }))
                .catch((error) => sendResponse({ success: false, error: `Session recording failed (is this a normal web page? ${error.message})` }));
            return true;

        case 'session_stop':
            getActiveTab()
                .then((tab) => browser.tabs
                    .sendMessage(tab.id, { action: 'session_recorder_stop' })
                    .catch(() => ({ ok: false })) // tab may have navigated away
                )
                .then(() => {
                    const session = sessionStop();
                    sendResponse({ success: true, session });
                })
                .catch((error) => {
                    const session = sessionStop();
                    sendResponse({ success: true, session, warning: error.message });
                });
            return true;

        case 'session_status':
            sendResponse({
                recording: !!activeSession,
                eventCount: activeSession ? activeSession.events.length : 0,
                startedAt: activeSession ? activeSession.startedAt : null,
            });
            break;

        case 'session_get':
            // Return the full active (or last stored) session for export.
            if (activeSession) {
                sendResponse({ success: true, session: activeSession });
            } else {
                browser.storage.local.get(SESSION_STORAGE_KEY)
                    .then((stored) => sendResponse({
                        success: !!stored[SESSION_STORAGE_KEY],
                        session: stored[SESSION_STORAGE_KEY] || null,
                    }))
                    .catch((error) => sendResponse({ success: false, error: error.message }));
            }
            return true;

        case 'session_clear':
            activeSession = null;
            browser.storage.local.remove(SESSION_STORAGE_KEY)
                .then(() => sendResponse({ success: true }))
                .catch((error) => sendResponse({ success: false, error: error.message }));
            return true;

        case 'toggle_inspector':
        case 'activate_inspector':
        case 'deactivate_inspector':
        case 'get_inspector_state':
            getActiveTab()
                .then((tab) => browser.tabs.sendMessage(tab.id, { action: message.action }))
                .then((resp) => sendResponse(resp || { active: false }))
                .catch((error) => sendResponse({ error: error.message }));
            return true;

        case 'element_inspected': {
            // Forward the picked element to the sidebar (visual element
            // picking). The sidebar listens for this via onMessage.
            browser.runtime.sendMessage({
                action: 'element_inspected',
                element: message.element,
                url: message.url,
                title: message.title,
            });
            sendResponse({ ok: true });
            break;
        }

        // -- Human-in-the-loop page actions --------------------------------
        // Click / type / navigate must run in the page context (content script).
        // The sidebar shows the confirmation modal BEFORE sending these.
        case 'page_click':
        case 'page_type':
        case 'page_navigate': {
            const contentAction = {
                page_click: 'click_element',
                page_type: 'type_text',
                page_navigate: 'navigate',
            }[message.action];
            getActiveTab()
                .then((tab) => browser.tabs.sendMessage(tab.id, {
                    action: contentAction,
                    selector: message.selector,
                    uid: message.uid,
                    text: message.text,
                    url: message.url,
                }))
                .then((resp) => sendResponse(resp))
                .catch((error) => sendResponse({
                    error: `Page action failed (is the page a normal web page? ${error.message})`,
                }));
            return true;
        }

        // -- Agent task execution (local, step-streaming) -------------------
        case 'run_agent_task': {
            const { task, options } = message;
            if (!task) {
                sendResponse({ error: 'Missing task description' });
                break;
            }

            // Stream progress back to the UI over runtime messages.
            // The agent loop can outlive short UI disconnects; handlers
            // no-op when no listener is present.
            const progressHandler = (step) => {
                browser.runtime.sendMessage({
                    type: 'agent_step',
                    taskId: message.taskId,
                    step,
                }).catch(() => {});
            };

            const doneHandler = (result) => {
                browser.runtime.sendMessage({
                    type: 'agent_done',
                    taskId: message.taskId,
                    result,
                }).catch(() => {});
            };

            const errorHandler = (error) => {
                browser.runtime.sendMessage({
                    type: 'agent_error',
                    taskId: message.taskId,
                    error,
                }).catch(() => {});
            };

            runAgentTask(task, {
                ...options,
                onStep: progressHandler,
                onDone: doneHandler,
                onError: errorHandler,
            })
            .then(() => sendResponse({ started: true }))
            .catch((error) => sendResponse({ error: error.message }));

            return true; // Keep channel open for async response
        }

        case 'abort_agent_task': {
            abortAgentTask();
            sendResponse({ aborted: true });
            break;
        }

        default:
            console.warn('[Zen Agentic] Unknown action:', message.action);
            sendResponse({ error: 'Unknown action' });
    }

    return true; // Will respond asynchronously if needed
});

/**
 * Initialize extension
 */
console.log('[Zen Agentic] Background service worker initialized (MV3)');

// Open the sidebar UI on toolbar action click.
// - Firefox/Zen: sidebar_action is declared in the manifest, so clicking the
//   toolbar button opens the native sidebar directly (onClicked does not fire).
// - Chrome/Edge: no sidebar API; action.onClicked opens sidebar.html in a tab.
browser.action.onClicked.addListener(() => {
    if (browser.sidebarAction && browser.sidebarAction.open) {
        browser.sidebarAction.open().catch(() => openUiAsTab());
    } else {
        openUiAsTab();
    }
});

function openUiAsTab() {
    browser.tabs.create({ url: browser.runtime.getURL('sidebar.html') }).catch(() => {});
}

// Point the native sidebar at sidebar.html so Firefox/Zen users get the full
// UI (chat, playground, inspector, sessions) instead of a blank panel.
if (browser.sidebarAction && browser.sidebarAction.setPanel) {
    browser.sidebarAction.setPanel({ panel: browser.runtime.getURL('sidebar.html') }).catch(() => {});
}

// Reconnect on demand if the worker was terminated while a port existed
browser.runtime.onStartup.addListener(() => {
    isConnected = false;
    nativePort = null;
    connecting = false;
});

// Eagerly connect when the worker boots (best-effort; may be re-created)
setTimeout(connectToNativeHost, 500);

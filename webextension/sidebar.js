// Sidebar UI script for Zen Agentic AI Extension
'use strict';

// ============================================================
// STATE
// ============================================================

const connectionStatus = document.getElementById('connectionStatus');
const statusText = document.getElementById('statusText');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const btnSnapshot = document.getElementById('btnSnapshot');
const btnScreenCapture = document.getElementById('btnScreenCapture');
const btnAnalyze = document.getElementById('btnAnalyze');
const btnNetwork = document.getElementById('btnNetwork');
const btnClick = document.getElementById('btnClick');
const btnType = document.getElementById('btnType');
const btnGo = document.getElementById('btnGo');
const btnAllowlist = document.getElementById('btnAllowlist');

let isConnected = false;
let messageId = 0;
let confirmationPending = null;

// Audit log of confirmed AI-driven actions (exportable, privacy-local)
const auditLog = [];

function recordAudit(entry) {
  auditLog.push({ ts: new Date().toISOString(), ...entry });
}

// ============================================================
// CORE HELPERS
// ============================================================

/**
 * Append a message bubble to the chat view.
 * @returns {HTMLElement} the message element (so callers can remove it later)
 */
function addMessage(text, kind = 'assistant') {
  const el = document.createElement('div');
  el.className = `message ${kind}`;
  if (kind === 'loading') {
    el.innerHTML = `<span class="loading"></span> ${escapeHtml(text)}`;
  } else {
    el.textContent = text;
  }
  chatMessages.appendChild(el);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return el;
}

/** Send an action to the background script and await its response. */
function sendToBackground(action, extra = {}) {
  return browser.runtime.sendMessage({ action, ...extra });
}

/** Send a raw JSON-RPC request to the native host via background. */
function sendToNative(method, params = {}) {
  return sendToBackground('send_to_native', {
    data: { id: `native_${++messageId}`, method, params },
  }).then((resp) => {
    if (!resp || resp.success === false) {
      throw new Error((resp && resp.error) || 'Native request failed');
    }
    return resp.result;
  });
}

/** Invoke an MCP tool by name through the native host. */
function callMcpTool(toolName, args = {}) {
  return sendToNative('call_mcp_tool', { tool_name: toolName, arguments: args });
}

/** Send a destructive action to the native host after consent bookkeeping. */
function sendToNativeWithConfirmation(method, params = {}) {
  recordAudit({ action: method, params, confirmed: true });
  return sendToNative(method, params);
}

/** Send a destructive page action (click/type/navigate) with audit bookkeeping. */
function sendPageActionWithConfirmation(action, params = {}) {
  recordAudit({ action, params, confirmed: true });
  return sendToBackground(action, params);
}

/** Render an MCP analysis result as readable text. */
function formatAnalysis(res) {
  if (!res) return '';
  const data = res.data !== undefined ? res.data : res;
  if (typeof data === 'string') return data;
  const lines = [];
  const push = (label, value) => {
    if (value === undefined || value === null) return;
    if (typeof value === 'object') value = JSON.stringify(value);
    lines.push(`${label}: ${value}`);
  };
  push('Summary', data.summary);
  push('Response', data.response);
  push('Text', data.text);
  if (data.sentiment) {
    push('Sentiment', `pos ${data.sentiment.positive} / neg ${data.sentiment.negative} / neu ${data.sentiment.neutral}`);
  }
  if (Array.isArray(data.entities) && data.entities.length) {
    push('Entities', data.entities.slice(0, 10).map((e) => `${e.text} (${e.type})`).join(', '));
  }
  if (Array.isArray(data.keywords) && data.keywords.length) {
    push('Keywords', data.keywords.join(', '));
  }
  if (data.intent) push('Intent', JSON.stringify(data.intent));
  if (!lines.length) return JSON.stringify(data).slice(0, 500);
  return lines.join('\n');
}

/** Enable/disable tool buttons based on connection state. */
function setToolsEnabled(enabled) {
  const buttons = [
    btnSnapshot, btnNetwork, btnAnalyze, btnScreenCapture,
    btnClick, btnType, btnGo, btnAllowlist,
  ];
  for (const btn of buttons) {
    if (btn) btn.disabled = !enabled;
  }
  if (chatInput) chatInput.disabled = !enabled;
  if (sendBtn) sendBtn.disabled = !enabled;
}

// Phase 2: User consent preferences
let globalAllowlist = new Set();  // method types user has "never ask again" for
const consentExpiryDays = 365;   // 1 year expiry
const consentExpiryMs = consentExpiryDays * 24 * 60 * 60 * 1000;

// ============================================================
// CONFIRMATION FLOW — Phases 1-2 Complete
// ============================================================

/**
 * Show a confirmation modal dialog for potentially destructive operations.
 * @param {Object} options
 *   - title: Dialog title string
 *   - text: Dialog message text string
 *   - confirmText: Confirm button label (default: "Confirm")
 *   - cancelText: Cancel button label (default: "Cancel")
 *   - onConfirm: Callback when user confirms
 *   - onCancel: Callback when user cancels
 *   - timeoutMs: Auto-cancel after ms (default: 30000)
 *   - skipAllowed: Whether allowlist check is performed (default true)
 */
function showConfirmation({
  title,
  text,
  confirmText = "Confirm",
  cancelText = "Cancel",
  methodType = null,
  timeoutMs = 30000,
  skipAllowed = true,
} = {}) {
  // Returns Promise<boolean>: true when the user confirms, false otherwise.
  return new Promise((resolve) => {
    // Remove existing modal if any
    if (confirmationPending && confirmationPending.modal && confirmationPending.modal.parentNode) {
      confirmationPending.modal.parentNode.removeChild(confirmationPending.modal);
    }

    // Check global allowlist - if user has "never ask again" for this type, skip
    if (skipAllowed && methodType &&
        (globalAllowlist.has(methodType) || globalAllowlist.has('*'))) {
      resolve(true);
      return;
    }

    // Create modal overlay
    const modal = document.createElement('div');
    modal.style.cssText = `
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 9999;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    `;

    // Create modal panel
    const panel = document.createElement('div');
    panel.style.cssText = `
      background: #fff;
      border-radius: 12px;
      padding: 24px 32px;
      max-width: 480px;
      width: 92%;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15);
      text-align: center;
    `;

    panel.innerHTML = `
      <h3 style="margin: 0 0 16px; font-size: 18px; color: #1a1a1a;">${escapeHtml(title)}</h3>
      <p style="margin: 0 0 24px; color: #555; font-size: 14px; line-height: 1.5;">${escapeHtml(text)}</p>
      <div style="display: flex; gap: 16px; justify-content: center; margin-top: 8px;">
        <button class="confirm-cancel" style="flex: 1; padding: 10px 20px; background: #f0f0f0; border: none; border-radius: 8px; cursor: pointer; font-size: 14px;">${escapeHtml(cancelText)}</button>
        <button class="confirm-confirm" style="flex: 1; padding: 10px 20px; background: #e60909; color: white; border: none; border-radius: 8px; cursor: pointer; font-size: 14px;">${escapeHtml(confirmText)}</button>
      </div>
      ${methodType ? `<label style="display:block; margin-top: 14px; font-size: 12px; color: #888;">
        <input type="checkbox" class="confirm-allowlist" /> Don't ask again for "${escapeHtml(methodType)}" actions
      </label>` : ''}
    `;

    modal.appendChild(panel);
    document.body.appendChild(modal);

    let settled = false;
    const finish = (accepted) => {
      if (settled) return;
      settled = true;
      if (modal.parentNode) modal.parentNode.removeChild(modal);
      confirmationPending = null;
      if (accepted) {
        const allowBox = panel.querySelector('.confirm-allowlist');
        if (allowBox && allowBox.checked && methodType) {
          markConsentGiven(methodType);
        }
      }
      resolve(accepted);
    };

    confirmationPending = { modal };

    // Auto-cancel timeout
    if (timeoutMs) {
      setTimeout(() => finish(false), timeoutMs);
    }

    panel.querySelector('.confirm-cancel').addEventListener('click', () => finish(false));
    panel.querySelector('.confirm-confirm').addEventListener('click', () => finish(true));
  });
}

/**
 * Escape HTML to prevent injection.
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Mark a method type as globally consented (never ask again).
 * @param {string} methodType - The method category (e.g., "click", "type", "navigate")
 */
function markConsentGiven(methodType) {
  globalAllowlist.add(methodType);
  const expiry = Date.now() + consentExpiryMs;
  localStorage.setItem(`consent_${methodType}_expiry`, expiry);
  addMessage(`✅ Confirmation disabled for "${methodType}" actions (1 year)`, 'system');
}

/**
 * Check if we have global consent for a method type.
 * @param {string} methodType - The method category
 * @returns {boolean} - True if consented and not expired
 */
function hasGlobalConsent(methodType) {
  const expiry = localStorage.getItem(`consent_${methodType}_expiry`);
  if (!expiry) return false;
  // Check if not expired
  if (Date.now() > parseInt(expiry)) {
    localStorage.removeItem(`consent_${methodType}_expiry`);
    return false;
  }
  globalAllowlist.add(methodType);
  return true;
}

/**
 * Toggle confirmation on/off for a method type.
 * @param {string} methodType - The method category
 */
function toggleConfirmation(methodType) {
  if (globalAllowlist.has(methodType)) {
    // User has "never ask again" — show remove option
    if (confirm(`Disable "never ask again" for "${methodType}" actions?\nThis will re-enable confirmations.`)) {
      globalAllowlist.delete(methodType);
      localStorage.removeItem(`consent_${methodType}_expiry`);
      addMessage(`✅ Confirmations re-enabled for "${methodType}" actions`, 'system');
    }
  } else {
    // User doesn't have allowlist entry — show add option
    if (confirm(`Enable "never ask again" for "${methodType}" actions?\nYou'll be asked once more, then confirmations will be skipped.`)) {
      markConsentGiven(methodType);
    }
  }
  updateAllowlistUI();
}

/**
 * Update the allowlist UI.
 */
function updateAllowlistUI() {
  renderAllowlistPanel();
}

/**
 * Initialize the allowlist UI after connection.
 */
function initAllowlistUI() {
  // Restore persisted consents from localStorage (with expiry)
  for (const type of CONSENT_TYPES) {
    hasGlobalConsent(type);
  }
  renderAllowlistPanel();
}

// ============================================================
// Connection State
// ============================================================

let connected = false;

function updateConnectionStatus(connectedStatus) {
  const changed = connected !== connectedStatus;
  connected = connectedStatus;
  if (connectionStatus) connectionStatus.classList.toggle('connected', connected);
  if (statusText) statusText.textContent = connected ? 'Connected' : 'Disconnected';
  setToolsEnabled(connected);
  if (changed) {
    addMessage(connected ? 'Connected to native host.' : 'Disconnected from native host.',
               connected ? 'system' : 'error');
  }
  // Initialize allowlist UI after connection
  initAllowlistUI();
}

// ============================================================
// Tool Handlers — with Confirmation Flows (Phases 1-3)
// ============================================================

/** Snapshot handler */
btnSnapshot.addEventListener('click', async () => {
  addMessage('Taking page snapshot...', 'system');
  try {
    const snap = await sendToBackground('get_dom_snapshot');
    if (snap && snap.error) throw new Error(snap.error);
    const interactive = Array.isArray(snap.interactiveElements)
      ? snap.interactiveElements.length
      : (snap.interactiveElements || 0);
    addMessage([
      `URL: ${snap.url}`,
      `Title: ${snap.title}`,
      `Elements: ${snap.elementCount}`,
      `Interactive: ${interactive}`,
    ].join('\n'), 'assistant');
  } catch (err) {
    addMessage(`Snapshot failed: ${err.message}`, 'error');
  }
});

/** Network requests handler */
btnNetwork.addEventListener('click', async () => {
  addMessage('Fetching network requests...', 'system');
  try {
    const reqs = await sendToBackground('get_network_requests', { limit: 20 });
    if (reqs && reqs.error) {
      addMessage(reqs.error, 'error');
      return;
    }
    if (!reqs || !reqs.length) {
      addMessage('No recent network requests found.', 'assistant');
      return;
    }
    const lines = reqs.slice(-5).map((r) =>
      `${r.method || '?'} ${r.status || r.error || '?'} ${String(r.url).slice(0, 60)}`);
    addMessage(`Found ${reqs.length} requests:\n${lines.join('\n')}`, 'assistant');
  } catch (err) {
    addMessage(`Network query failed: ${err.message}`, 'error');
  }
});

/** Analyze page handler */
async function getActivePageText() {
  const content = await sendToBackground('get_page_text');
  if (content && content.error) throw new Error(content.error);
  return (content && content.text) || '';
}

btnAnalyze.addEventListener('click', async () => {
  addMessage('Analyzing page content...', 'system');
  try {
    const text = await getActivePageText();
    if (!text) {
      addMessage('No page text available on this tab (browser-internal pages are not accessible).', 'error');
      return;
    }
    const res = await callMcpTool('extract_page_content', {
      include_nlp: true,
      max_length: 4000,
      text,
    });
    addMessage(formatAnalysis(res) || 'Analysis complete.', 'assistant');
  } catch (err) {
    addMessage(`Analysis failed: ${err.message}`, 'error');
  }
});

/** Screen capture handler (macOS: real frames; Windows/Linux: honest stub) */
btnScreenCapture.addEventListener('click', async () => {
  addMessage('Requesting screen capture...', 'system');
  try {
    const init = await sendToNative('init_screen_capture');
    const platform = (init && init.platform) || 'unknown';

    if (platform !== 'macos') {
      addMessage(
        `Screen capture is not implemented on ${platform} yet — the native host returns no frames on this platform. Everything else (MCP tools, agent tasks, sessions) works. Track it in the repo issues.`,
        'system'
      );
      return;
    }

    const perm = await sendToNative('check_screen_capture_permission');
    if (perm && perm.has_permission === false) {
      addMessage('Screen Recording permission not granted.\nSystem Settings → Privacy & Security → Screen & System Audio Recording, enable zen-agentic-native, then restart Zen.', 'error');
      return;
    }
    const frame = await sendToNative('capture_frame_jpeg');
    if (frame && (frame.data || frame.size)) {
      addMessage(`Screen capture received (${frame.size || 0} bytes).`, 'assistant');
    } else {
      addMessage('No frame captured. Check Screen Recording permission.', 'error');
    }
  } catch (err) {
    addMessage(`Screen capture failed: ${err.message}`, 'error');
  }
});

/** Chat submission — routes to agent task runner for step-streaming */
async function handleSubmit() {
  const text = chatInput.value.trim();
  if (!text) return;

  addMessage(text, 'user');
  chatInput.value = '';

  // Start agent task with step streaming
  const taskId = `task_${Date.now()}`;
  const loading = addMessage('Starting task...', 'loading');

  try {
    const response = await sendToBackground('run_agent_task', {
      taskId,
      task: text,
      options: {
        maxSteps: 10,
        autoConfirm: false,  // HITL: require confirmation for destructive actions
      },
    });

    if (response.error) {
      throw new Error(response.error);
    }

    loading.remove();
    addMessage('Task started. Watching progress...', 'system');

  } catch (err) {
    loading.remove();
    addMessage(`Error: ${err.message}`, 'error');
  }
}

// Agent task progress handler — listens for step events from background
// (MV3: events arrive without the `from` marker since the service worker
// sends bare runtime messages; accept both shapes.)
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.from === 'sidebar') return;

  switch (message.type) {
    case 'agent_step':
      handleAgentStep(message.step);
      break;

    case 'agent_done':
      handleAgentDone(message.result);
      break;

    case 'agent_error':
      handleAgentError(message.error);
      break;

    case 'agent_confirm_request':
      // Destructive action requires user confirmation
      handleAgentConfirmRequest(message.step).then((confirmed) => {
        sendResponse({ confirmed });
      });
      return true; // Keep channel open for async response
  }
});

/**
 * Show confirmation modal for an agent task step.
 * @param {object} step - { action, description, params }
 * @returns {Promise<boolean>} - true if user confirmed
 */
async function handleAgentConfirmRequest(step) {
  const { action, description, params } = step;

  // Map action to user-friendly title and method type for allowlist
  const actionMap = {
    agent_click: { title: 'Confirm Element Click', methodType: 'click' },
    agent_type: { title: 'Confirm Text Input', methodType: 'type' },
    agent_navigate: { title: 'Confirm Navigation', methodType: 'navigate' },
    form_filling: { title: 'Confirm Form Fill', methodType: 'form' },
  };

  const { title, methodType } = actionMap[action] || { title: 'Confirm Action', methodType: action };

  // Build detailed text from params
  let detailText = description || `Perform ${action}`;
  if (params.text) detailText += `: "${params.text}"`;
  if (params.url) detailText += ` to ${params.url}`;
  if (params.field) detailText += ` in field "${params.field}"`;

  const confirmed = await showConfirmation({
    title,
    text: detailText,
    confirmText: 'Proceed',
    cancelText: 'Skip',
    methodType,
    timeoutMs: 60000, // 1 minute timeout for agent tasks
  });

  return confirmed;
}

/** Render a single step from the agent task runner */
function handleAgentStep(step) {
  const { type, step: planStep, result, observation } = step;

  switch (type) {
    case 'observe':
      addMessage(`📄 Observed page: ${observation.title || 'Untitled'} (${observation.elementCount} elements)`, 'system');
      break;

    case 'plan':
      addMessage(`📋 Plan: ${planStep.steps.length} step(s) identified`, 'system');
      break;

    case 'execute_start':
      addMessage(`▶️ ${planStep.description || planStep.action}`, 'loading');
      break;

    case 'execute_done':
      if (result.success) {
        addMessage(`✅ ${planStep.description || planStep.action} — done`, 'system');
      } else {
        addMessage(`❌ ${planStep.description || planStep.action} — ${result.error}`, 'error');
      }
      break;

    case 'execute_cancelled':
      addMessage(`⏸️ ${planStep.description || planStep.action} — cancelled by user`, 'system');
      break;
  }
}

/** Task completed */
function handleAgentDone(result) {
  addMessage('✓ Task complete', 'assistant');
  if (result.result) {
    addMessage(formatAnalysis(result.result), 'assistant');
  }
}

/** Task failed */
function handleAgentError(error) {
  addMessage(`✗ Task failed: ${error.error || error.message}`, 'error');
}

sendBtn.addEventListener('click', handleSubmit);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSubmit();
  }
});

// ============================================================
// Phase 3: Enhanced Tool Handlers with Confirmation & Allowlist
// ============================================================

/** Click element — with confirmation and allowlist toggle */
btnClick.addEventListener('click', async () => {
  try {
    const confirmed = await showConfirmation({
      title: 'Confirm Element Click',
      text: 'This will simulate a click on a DOM element. Proceed?',
      confirmText: 'Click',
      cancelText: 'Cancel',
      methodType: 'click',
    });

    if (!confirmed) {
      addMessage('Click cancelled by user.', 'system');
      return;
    }

    // Prompt for selector
    const selector = prompt('Enter CSS selector for the element to click:\n(e.g., "button.submit", "#submit-btn", ".menu-item"):');
    if (!selector) {
      addMessage('No selector provided. Click cancelled.', 'system');
      return;
    }

    addMessage('Preparing to click: ' + selector, 'system');
    const res = await sendToBackground('page_click', { selector });
    if (res && res.error) {
      addMessage(`Click failed: ${res.error}`, 'error');
    } else {
      addMessage(`Click result: ${JSON.stringify(res)}`, 'assistant');
    }
  } catch (err) {
    addMessage(`Click failed: ${err.message}`, 'error');
  }
});

/** Type text — with confirmation and allowlist toggle */
btnType.addEventListener('click', async () => {
  try {
    const confirmed = await showConfirmation({
      title: 'Confirm Text Input',
      text: 'This will type text into a focused DOM element. Proceed?',
      confirmText: 'Type',
      cancelText: 'Cancel',
      methodType: 'type',
    });

    if (!confirmed) {
      addMessage('Text input cancelled by user.', 'system');
      return;
    }

    const text = prompt('Enter the text to type:\n(e.g., "Hello World", "submit_form", "username_field"):');
    if (!text) {
      addMessage('No text provided. Typing cancelled.', 'system');
      return;
    }

    addMessage('Preparing to type: ' + text, 'system');
    const res = await sendToBackground('page_type', { text });
    if (res && res.error) {
      addMessage(`Typing failed: ${res.error}`, 'error');
    } else {
      addMessage(`Type result: ${JSON.stringify(res)}`, 'assistant');
    }
  } catch (err) {
    addMessage(`Typing failed: ${err.message}`, 'error');
  }
});

/** Go to URL — with confirmation and allowlist toggle */
btnGo.addEventListener('click', async () => {
  try {
    const confirmed = await showConfirmation({
      title: 'Confirm Navigation',
      text: 'This will navigate the browser to a new URL. Proceed?',
      confirmText: 'Go',
      cancelText: 'Cancel',
      methodType: 'navigate',
    });

    if (!confirmed) {
      addMessage('Navigation cancelled by user.', 'system');
      return;
    }

    const url = prompt('Enter the URL to navigate to:\n(e.g., "https://example.com", "https://github.com"):');
    if (!url) {
      addMessage('No URL provided. Navigation cancelled.', 'system');
      return;
    }

    addMessage('Preparing navigation to: ' + url, 'system');
    const res = await sendToBackground('page_navigate', { url });
    if (res && res.error) {
      addMessage(`Navigation failed: ${res.error}`, 'error');
    } else {
      addMessage(`Navigation result: ${JSON.stringify(res)}`, 'assistant');
    }
  } catch (err) {
    addMessage(`Navigation failed: ${err.message}`, 'error');
  }
});

// ============================================================
// Phase 3: Allowlist Management UI
// ============================================================

/** Allowlist toggle button — opens/closes the consent panel */
btnAllowlist.addEventListener('click', () => {
  const panel = document.getElementById('allowlistPanel');
  if (panel) {
    panel.classList.toggle('open');
    renderAllowlistPanel();
  }
});

const CONSENT_TYPES = ['click', 'type', 'navigate'];

function renderAllowlistPanel() {
  const info = document.getElementById('allowlistInfo');
  if (!info) return;
  info.innerHTML = '';
  for (const type of CONSENT_TYPES) {
    const row = document.createElement('div');
    row.className = 'allowlist-item';
    const label = document.createElement('span');
    label.textContent = `${type}: ${globalAllowlist.has(type) ? 'no confirmation' : 'always confirm'}`;
    const btn = document.createElement('button');
    btn.textContent = globalAllowlist.has(type) ? 'Re-enable prompts' : 'Skip prompts';
    btn.addEventListener('click', () => toggleConfirmation(type));
    row.appendChild(label);
    row.appendChild(btn);
    info.appendChild(row);
  }
}

/** Export the session audit log as a JSON download. */
const btnExportAudit = document.getElementById('btnExportAudit');
if (btnExportAudit) {
  btnExportAudit.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), entries: auditLog }, null, 2)],
      { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zen-agentic-audit-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addMessage(`Audit log exported (${auditLog.length} entries).`, 'system');
  });
}

// ============================================================
// Tabs: Chat / Playground / Inspector
// ============================================================

const tabChat = document.getElementById('tabChat');
const tabSessions = document.getElementById('tabSessions');
const tabPlayground = document.getElementById('tabPlayground');
const tabInspector = document.getElementById('tabInspector');
const chatView = document.getElementById('chatView');
const sessionsView = document.getElementById('sessionsView');
const playgroundView = document.getElementById('playgroundView');
const inspectorView = document.getElementById('inspectorView');

let playgroundMounted = false;

function activateTab(name) {
  for (const [btn, view] of [[tabChat, chatView], [tabSessions, sessionsView], [tabPlayground, playgroundView], [tabInspector, inspectorView]]) {
    if (!btn || !view) continue;
    const active = btn.id === `tab${name}`;
    btn.classList.toggle('active', active);
    view.classList.toggle('active', active);
  }
  if (name === 'Playground' && !playgroundMounted && window.MCPPlayground && playgroundView) {
    try {
      window.MCPPlayground.mount(playgroundView);
      playgroundMounted = true;
    } catch (err) {
      console.warn('[Zen Agentic] Playground mount failed:', err);
    }
  }
}

if (tabChat) tabChat.addEventListener('click', () => activateTab('Chat'));
if (tabSessions) tabSessions.addEventListener('click', () => { activateTab('Sessions'); refreshSessionStatus(); });
if (tabPlayground) tabPlayground.addEventListener('click', () => activateTab('Playground'));
if (tabInspector) tabInspector.addEventListener('click', () => activateTab('Inspector'));

// ============================================================
// Sessions tab: record / export / import / replay (Phase 2.1)
// ============================================================

const btnSessionRecord = document.getElementById('btnSessionRecord');
const btnSessionExport = document.getElementById('btnSessionExport');
const btnSessionImport = document.getElementById('btnSessionImport');
const btnSessionClear = document.getElementById('btnSessionClear');
const sessionStatus = document.getElementById('sessionStatus');
const sessionReplay = document.getElementById('sessionReplay');
const sessionReplayEvents = document.getElementById('sessionReplayEvents');
const sessionReplayPos = document.getElementById('sessionReplayPos');
const sessionFileInput = document.getElementById('sessionFileInput');

let sessionRecording = false;
let replaySession = null;
let replayIndex = 0;

function setSessionStatus(text, kind = 'system') {
  if (!sessionStatus) return;
  sessionStatus.style.display = 'block';
  sessionStatus.className = `message ${kind}`;
  sessionStatus.textContent = text;
}

/** Update the Record button's Lucide glyph (circle ↔ square) and label. */
function setSessionRecordButtonUI(recording) {
  if (!btnSessionRecord) return;
  const iconEl = btnSessionRecord.querySelector('.ui-icon');
  const labelEl = btnSessionRecord.querySelector('.btn-label');
  if (iconEl && window.ZenIcons) {
    window.ZenIcons.set(iconEl, recording ? 'square' : 'circle');
  }
  if (labelEl) {
    labelEl.textContent = recording ? 'Stop Recording' : 'Start Recording';
  }
}

async function refreshSessionStatus() {
  try {
    const st = await sendToBackground('session_status');
    sessionRecording = !!st.recording;
    setSessionRecordButtonUI(sessionRecording);
    if (sessionRecording) {
      setSessionStatus(`Recording… ${st.eventCount} events so far (started ${new Date(st.startedAt).toLocaleTimeString()})`, 'system');
    }
    // Enable buttons when connected (same gate as tool buttons).
    const enabled = connected;
    for (const btn of [btnSessionExport, btnSessionImport, btnSessionClear, btnSessionRecord]) {
      if (btn) btn.disabled = !enabled;
    }
  } catch {
    // connection poll will retry
  }
}

if (btnSessionRecord) {
  btnSessionRecord.addEventListener('click', async () => {
    try {
      if (sessionRecording) {
        const resp = await sendToBackground('session_stop');
        const count = resp.session ? resp.session.eventCount : 0;
        setSessionStatus(`Recording stopped — ${count} events captured. Export to save, or import another session.`, 'success');
      } else {
        const resp = await sendToBackground('session_start');
        if (!resp.success) throw new Error(resp.error);
        setSessionStatus(`Recording started on ${resp.session.recordingUrl}`, 'success');
      }
      sessionRecording = !sessionRecording;
      setSessionRecordButtonUI(sessionRecording);
    } catch (err) {
      setSessionStatus(`Session error: ${err.message}`, 'error');
    }
  });
}

if (btnSessionExport) {
  btnSessionExport.addEventListener('click', async () => {
    try {
      const resp = await sendToBackground('session_get');
      if (!resp.success || !resp.session) {
        setSessionStatus('No session to export. Record one first.', 'error');
        return;
      }
      const blob = new Blob([JSON.stringify(resp.session, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${resp.session.id}.zen-session`;
      a.click();
      URL.revokeObjectURL(url);
      setSessionStatus(`Exported ${resp.session.eventCount} events as ${a.download}`, 'success');
    } catch (err) {
      setSessionStatus(`Export failed: ${err.message}`, 'error');
      console.error('[Zen Agentic] Session export failed:', err);
    }
  });
}

if (btnSessionImport) {
  btnSessionImport.addEventListener('click', () => sessionFileInput && sessionFileInput.click());
}

if (sessionFileInput) {
  sessionFileInput.addEventListener('change', async () => {
    const file = sessionFileInput.files && sessionFileInput.files[0];
    sessionFileInput.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const session = JSON.parse(text);
      if (!session || session.format !== 'zen-session' || !Array.isArray(session.events)) {
        throw new Error('Not a valid .zen-session file');
      }
      replaySession = session;
      replayIndex = 0;
      renderReplay();
      setSessionStatus(`Loaded "${file.name}" — ${session.eventCount || session.events.length} events. Step through with Prev/Next.`, 'success');
    } catch (err) {
      setSessionStatus(`Import failed: ${err.message}`, 'error');
    }
  });
}

if (btnSessionClear) {
  btnSessionClear.addEventListener('click', async () => {
    try {
      await sendToBackground('session_clear');
      replaySession = null;
      if (sessionReplay) sessionReplay.style.display = 'none';
      setSessionStatus('Stored session cleared.', 'system');
    } catch (err) {
      setSessionStatus(`Clear failed: ${err.message}`, 'error');
    }
  });
}

// ---- Replay renderer ----

function formatEvent(ev) {
  const t = ev.ts ? new Date(ev.ts).toLocaleTimeString() : '';
  switch (ev.type) {
    case 'session_start': return `${t} ▶ Session started (${ev.page || ''})`;
    case 'session_end': return `${t} ■ Session ended (${ev.page || ''})`;
    case 'click': return `${t} 🖱 Click ${ev.element ? `on <${ev.element.tag}> "${(ev.element.text || '').slice(0, 40)}"` : ev.selector || ''}`;
    case 'input': return `${t} ⌨️ Input in ${ev.field || ev.selector || 'field'}: "${(ev.value || '').slice(0, 40)}"`;
    case 'key': return `${t} ⌨️ Key: ${ev.key}`;
    case 'scroll': return `${t} ↕ Scroll to y=${ev.y}`;
    case 'navigation': return `${t} 🔗 Navigate ${ev.from} → ${ev.to}`;
    case 'dom_mutation': return `${t} 🧬 DOM +${ev.added}/-${ev.removed}${ev.target ? ` on <${ev.target}>` : ''}`;
    default: return `${t} ${ev.type}`;
  }
}

function renderReplay() {
  if (!replaySession || !sessionReplay || !sessionReplayEvents) return;
  sessionReplay.style.display = 'block';
  const events = replaySession.events || [];
  replayIndex = Math.max(0, Math.min(replayIndex, events.length - 1));
  if (sessionReplayPos) {
    sessionReplayPos.textContent = `${replayIndex + 1} / ${events.length}`;
  }
  // Show a window of events around the current index.
  const start = Math.max(0, replayIndex - 4);
  const end = Math.min(events.length, replayIndex + 1);
  sessionReplayEvents.innerHTML = '';
  for (let i = start; i < end; i++) {
    const div = document.createElement('div');
    div.className = `message ${i === replayIndex ? 'user' : 'assistant'}`;
    div.style.marginTop = '6px';
    div.textContent = formatEvent(events[i]);
    sessionReplayEvents.appendChild(div);
  }
  sessionReplayEvents.scrollTop = sessionReplayEvents.scrollHeight;
}

const btnReplayPrev = document.getElementById('btnReplayPrev');
const btnReplayNext = document.getElementById('btnReplayNext');
if (btnReplayPrev) btnReplayPrev.addEventListener('click', () => { replayIndex--; renderReplay(); });
if (btnReplayNext) btnReplayNext.addEventListener('click', () => { replayIndex++; renderReplay(); });

// Inspector tab: toggle the overlay in the active tab
const btnToggleInspector = document.getElementById('btnToggleInspector');
const inspectorStatus = document.getElementById('inspectorStatus');
if (btnToggleInspector) {
  btnToggleInspector.addEventListener('click', async () => {
    try {
      const resp = await sendToBackground('toggle_inspector');
      if (inspectorStatus) {
        inspectorStatus.style.display = 'block';
        inspectorStatus.textContent = resp && resp.active
          ? 'Inspector overlay ACTIVE on the page. Hover elements to see UIDs; click to inspect.'
          : 'Inspector overlay deactivated.';
      }
    } catch (err) {
      if (inspectorStatus) {
        inspectorStatus.style.display = 'block';
        inspectorStatus.textContent = `Inspector toggle failed: ${err.message} (is the content script loaded on this page?)`;
      }
    }
  });
}

// ---------------------------------------------------------
// Visual element picking: render the element the user clicked
// on the page, and offer HITL actions on it.
// ---------------------------------------------------------
let pickedElement = null;
const pickedElementPanel = document.getElementById('pickedElementPanel');
const pickedElementInfo = document.getElementById('pickedElementInfo');

function renderPickedElement(info) {
  pickedElement = info;
  if (!pickedElementPanel || !pickedElementInfo) return;

  const lines = [];
  lines.push(`<strong>UID:</strong> ${escapeHtml(info.uid)}`);
  lines.push(`<strong>Tag:</strong> ${escapeHtml(info.tagName)}`);
  if (info.id) lines.push(`<strong>ID:</strong> #${escapeHtml(info.id)}`);
  if (info.classes && info.classes.length) lines.push(`<strong>Classes:</strong> .${info.classes.map(escapeHtml).join(' .')}`);
  lines.push(`<strong>Selector:</strong><br><span style="word-break:break-all">${escapeHtml(info.selector)}</span>`);
  if (info.xpath) lines.push(`<strong>XPath:</strong><br><span style="word-break:break-all">${escapeHtml(info.xpath)}</span>`);
  const b = info.boundingBox || {};
  lines.push(`<strong>Box:</strong> ${b.width}×${b.height} @ (${b.x}, ${b.y})`);
  if (info.textContent) lines.push(`<strong>Text:</strong> "${escapeHtml(info.textContent.slice(0, 120))}"`);
  if (info.a11y && info.a11y.role) lines.push(`<strong>Role:</strong> ${escapeHtml(info.a11y.role)}`);
  if (info.a11y && info.a11y.states && info.a11y.states.length) lines.push(`<strong>States:</strong> ${info.a11y.states.map(escapeHtml).join(', ')}`);

  pickedElementInfo.innerHTML = lines.join('<br>');
  pickedElementPanel.style.display = 'block';
}

browser.runtime.onMessage.addListener((message) => {
  if (message && message.action === 'element_inspected' && message.element) {
    renderPickedElement(message.element);
  }
});

const btnPickedClick = document.getElementById('btnPickedClick');
if (btnPickedClick) {
  btnPickedClick.addEventListener('click', async () => {
    if (!pickedElement) return;
    const confirmed = await showConfirmation({
      title: 'Confirm Element Click',
      text: `Click the picked element (${pickedElement.tagName}${pickedElement.id ? '#' + pickedElement.id : ''})?`,
      confirmText: 'Click',
      cancelText: 'Cancel',
      methodType: 'click',
    });
    if (!confirmed) return;
    try {
      const res = await sendToBackground('page_click', { selector: pickedElement.selector });
      if (res && res.error) {
        addMessage(`Click failed: ${res.error}`, 'error');
      } else {
        addMessage(`Click on ${pickedElement.tagName} succeeded.`, 'assistant');
      }
    } catch (err) {
      addMessage(`Click failed: ${err.message}`, 'error');
    }
  });
}

const btnPickedType = document.getElementById('btnPickedType');
if (btnPickedType) {
  btnPickedType.addEventListener('click', async () => {
    if (!pickedElement) return;
    const confirmed = await showConfirmation({
      title: 'Confirm Text Input',
      text: `Type text into the picked element (${pickedElement.tagName}${pickedElement.id ? '#' + pickedElement.id : ''})?`,
      confirmText: 'Type',
      cancelText: 'Cancel',
      methodType: 'type',
    });
    if (!confirmed) return;
    const text = prompt('Enter the text to type into the picked element:');
    if (!text) return;
    try {
      const res = await sendToBackground('page_type', { text, selector: pickedElement.selector });
      if (res && res.error) {
        addMessage(`Typing failed: ${res.error}`, 'error');
      } else {
        addMessage(`Typed into ${pickedElement.tagName}.`, 'assistant');
      }
    } catch (err) {
      addMessage(`Typing failed: ${err.message}`, 'error');
    }
  });
}

const btnPickedCopy = document.getElementById('btnPickedCopy');
if (btnPickedCopy) {
  btnPickedCopy.addEventListener('click', async () => {
    if (!pickedElement) return;
    try {
      await navigator.clipboard.writeText(pickedElement.selector);
      addMessage(`Selector copied: ${pickedElement.selector}`, 'assistant');
    } catch {
      addMessage(`Selector (copy failed — select manually): ${pickedElement.selector}`, 'system');
    }
  });
}

// "Copy as agent action": turn the picked element into a ready-made agent
// task-runner step (agent_click or agent_type), so users can visually
// compose agentic tasks. Prefers the stable data-zen-uid stamp.
const btnPickedAgent = document.getElementById('btnPickedAgent');
if (btnPickedAgent) {
  btnPickedAgent.addEventListener('click', async () => {
    if (!pickedElement) return;
    const isTextField = ['INPUT', 'TEXTAREA'].includes(pickedElement.tagName)
      || pickedElement.a11y?.role === 'textbox';
    const step = isTextField
      ? { action: 'agent_type', params: { uid: pickedElement.uid, text: '', field: pickedElement.uid }, description: `Type into the picked ${pickedElement.tagName} element` }
      : { action: 'agent_click', params: { uid: pickedElement.uid }, description: `Click the picked ${pickedElement.tagName} element` };
    const json = JSON.stringify(step, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      addMessage(`Agent action copied:\n${json}`, 'assistant');
    } catch {
      addMessage(`Agent action (copy failed — select manually):\n${json}`, 'system');
    }
  });
}

// ============================================================
// Boot
// ============================================================

// Restore persisted consents, then render UI
initAllowlistUI();

// Ask background for current connection state on load
sendToBackground('ping')
  .then((resp) => {
    if (resp && resp.pong) updateConnectionStatus(!!resp.connected);
  })
  .catch(() => {});

// MV3: service workers can terminate at any time, so poll connection
// state instead of relying on background push notifications.
async function pollConnection() {
  try {
    const resp = await sendToBackground('ping');
    if (resp && resp.pong) updateConnectionStatus(!!resp.connected);
  } catch {
    updateConnectionStatus(false);
  }
}
pollConnection();
setInterval(pollConnection, 5000);

setToolsEnabled(false);
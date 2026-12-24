/**
 * MCP Playground - Sidebar Module
 * 
 * Interactive playground for testing MCP tools against the live page.
 * Shows all available tools, lets you run them with custom parameters,
 * and displays formatted results with copy/export options.
 */

(function() {
    'use strict';

    // State
    let availableTools = [];
    let currentTool = null;
    let executionHistory = [];
    let isConnected = false;

    // DOM elements (created dynamically)
    let container = null;
    let toolSelect = null;
    let paramEditor = null;
    let resultDisplay = null;
    let historyList = null;
    let runButton = null;
    let statusIndicator = null;

    // Initialize playground UI
    function createUI() {
        container = document.createElement('div');
        container.id = 'zen-mcp-playground';
        container.style.cssText = `
            display: flex;
            flex-direction: column;
            height: 100%;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            font-size: 13px;
            background: #fafafa;
        `;

        container.innerHTML = `
            <style>
                #zen-mcp-playground * { box-sizing: border-box; }
                
                .playground-header {
                    padding: 16px;
                    border-bottom: 1px solid #e0e0e0;
                    background: white;
                }
                .playground-title {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    font-size: 16px;
                    font-weight: 600;
                    color: #1a1a1a;
                }
                .status-dot {
                    width: 10px;
                    height: 10px;
                    border-radius: 50%;
                    background: #ccc;
                }
                .status-dot.connected { background: #4caf50; }
                .status-dot.connecting { background: #ff9800; animation: pulse 1s infinite; }
                @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
                
                .playground-toolbar {
                    display: flex;
                    gap: 8px;
                    padding: 12px 16px;
                    border-bottom: 1px solid #e0e0e0;
                    background: white;
                    flex-wrap: wrap;
                }
                .tool-select-wrapper {
                    flex: 1;
                    min-width: 200px;
                }
                .tool-select {
                    width: 100%;
                    padding: 8px 12px;
                    border: 1px solid #e0e0e0;
                    border-radius: 6px;
                    font-size: 13px;
                    background: white;
                    cursor: pointer;
                }
                .tool-select:focus { outline: none; border-color: #1976d2; }
                
                .toolbar-btn {
                    padding: 8px 16px;
                    border: 1px solid #e0e0e0;
                    border-radius: 6px;
                    background: white;
                    cursor: pointer;
                    font-size: 12px;
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    transition: all 0.2s;
                }
                .toolbar-btn:hover { background: #f0f0f0; border-color: #ccc; }
                .toolbar-btn.primary { background: #1976d2; color: white; border-color: #1976d2; }
                .toolbar-btn.primary:hover { background: #1565c0; }
                .toolbar-btn:disabled { opacity: 0.5; cursor: not-allowed; }
                
                .playground-main {
                    display: flex;
                    flex: 1;
                    overflow: hidden;
                }
                
                .playground-panel {
                    flex: 1;
                    display: flex;
                    flex-direction: column;
                    min-width: 0;
                }
                
                .panel-header {
                    padding: 12px 16px;
                    background: white;
                    border-bottom: 1px solid #e0e0e0;
                    font-weight: 600;
                    color: #333;
                }
                
                .panel-content {
                    flex: 1;
                    overflow: auto;
                    padding: 16px;
                }
                
                .param-editor {
                    width: 100%;
                    height: 100%;
                    min-height: 300px;
                    padding: 12px;
                    border: 1px solid #e0e0e0;
                    border-radius: 6px;
                    font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
                    font-size: 12px;
                    line-height: 1.5;
                    background: #1e1e1e;
                    color: #d4d4d4;
                    resize: none;
                    outline: none;
                }
                .param-editor:focus { border-color: #1976d2; box-shadow: 0 0 0 2px rgba(25, 118, 210, 0.1); }
                
                .param-editor.placeholder { color: #6a9955; }
                
                .result-display {
                    width: 100%;
                    height: 100%;
                    min-height: 300px;
                    padding: 12px;
                    border: 1px solid #e0e0e0;
                    border-radius: 6px;
                    font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
                    font-size: 12px;
                    line-height: 1.5;
                    background: #1e1e1e;
                    color: #d4d4d4;
                    overflow: auto;
                    white-space: pre-wrap;
                    word-break: break-word;
                }
                .result-display.empty {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: #666;
                    background: #f5f5f5;
                }
                .result-display .json-key { color: #9cdcfe; }
                .result-display .json-string { color: #ce9178; }
                .result-display .json-number { color: #b5cea8; }
                .result-display .json-boolean { color: #569cd6; }
                .result-display .json-null { color: #888; }
                
                .history-panel {
                    width: 280px;
                    border-left: 1px solid #e0e0e0;
                    background: white;
                    display: flex;
                    flex-direction: column;
                }
                .history-list {
                    flex: 1;
                    overflow: auto;
                    padding: 8px;
                }
                .history-item {
                    padding: 10px 12px;
                    margin-bottom: 8px;
                    background: #f5f5f5;
                    border-radius: 6px;
                    cursor: pointer;
                    transition: all 0.2s;
                    border: 1px solid transparent;
                }
                .history-item:hover { background: #e8e8e8; border-color: #ddd; }
                .history-item.selected { background: #e3f2fd; border-color: #1976d2; }
                .history-item-tool { font-weight: 600; color: #1976d2; font-size: 12px; }
                .history-item-time { font-size: 11px; color: #888; margin-top: 2px; }
                .history-item-status { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 8px; }
                .history-item-status.success { background: #4caf50; }
                .history-item-status.error { background: #f44336; }
                .history-item-status.pending { background: #ff9800; }
                
                .tool-description {
                    padding: 12px 16px;
                    background: #f5f5f5;
                    border-top: 1px solid #e0e0e0;
                    color: #666;
                    font-size: 12px;
                    line-height: 1.5;
                }
                
                .schema-hint {
                    padding: 8px 12px;
                    background: #fff3e0;
                    border: 1px solid #ffcc80;
                    border-radius: 4px;
                    font-size: 11px;
                    color: #e65100;
                    margin: 8px 16px;
                }
                
                .execution-meta {
                    display: flex;
                    gap: 16px;
                    padding: 8px 16px;
                    background: #f5f5f5;
                    border-top: 1px solid #e0e0e0;
                    font-size: 11px;
                    color: #888;
                }
            </style>
            
            <div class="playground-header">
                <div class="playground-title">
                    <span class="status-dot" id="playgroundStatus"></span>
                    <span>MCP Playground</span>
                    <span id="connectionText" style="font-size:12px; color:#888; font-weight:400">Disconnected</span>
                </div>
            </div>
            
            <div class="playground-toolbar">
                <div class="tool-select-wrapper">
                    <select class="tool-select" id="toolSelect" disabled>
                        <option value="">Select a tool...</option>
                    </select>
                </div>
                <button class="toolbar-btn primary" id="runBtn" disabled>
                    <span class="loading" style="display:none; width:14px; height:14px; border:2px solid #fff; border-top-color:transparent; border-radius:50%; animation:spin 1s linear infinite;"></span>
                    <span>Run Tool</span>
                </button>
                <button class="toolbar-btn" id="clearBtn" title="Clear result">🗑️ Clear</button>
                <button class="toolbar-btn" id="copyBtn" title="Copy result" disabled>📋 Copy</button>
                <button class="toolbar-btn" id="exportBtn" title="Export as curl/JS/Python" disabled>📤 Export</button>
            </div>
            
            <div class="playground-main">
                <div class="playground-panel" style="flex: 2;">
                    <div class="panel-header">Parameters (JSON)</div>
                    <div class="panel-content">
                        <textarea class="param-editor" id="paramEditor" placeholder='{"key": "value"}' spellcheck="false"></textarea>
                        <div class="schema-hint" id="schemaHint" style="display:none"></div>
                        <div class="tool-description" id="toolDescription"></div>
                    </div>
                </div>
                
                <div class="playground-panel" style="flex: 3;">
                    <div class="panel-header">
                        Result
                        <div class="execution-meta" id="executionMeta" style="display:none; margin-top:8px; padding:0; background:transparent; border:none;"></div>
                    </div>
                    <div class="panel-content">
                        <div class="result-display empty" id="resultDisplay">Select a tool and click Run to see results</div>
                    </div>
                </div>
                
                <div class="history-panel">
                    <div class="panel-header">History (${executionHistory.length})</div>
                    <div class="history-list" id="historyList"></div>
                </div>
            </div>
        `;

        // Get references
        toolSelect = container.querySelector('#toolSelect');
        paramEditor = container.querySelector('#paramEditor');
        resultDisplay = container.querySelector('#resultDisplay');
        historyList = container.querySelector('#historyList');
        runButton = container.querySelector('#runBtn');
        statusIndicator = container.querySelector('#playgroundStatus');
        connectionText = container.querySelector('#connectionText');
        schemaHint = container.querySelector('#schemaHint');
        toolDescription = container.querySelector('#toolDescription');
        executionMeta = container.querySelector('#executionMeta');

        // Event listeners
        toolSelect.addEventListener('change', onToolChange);
        runButton.addEventListener('click', onRunTool);
        container.querySelector('#clearBtn').addEventListener('click', onClearResult);
        container.querySelector('#copyBtn').addEventListener('click', onCopyResult);
        container.querySelector('#exportBtn').addEventListener('click', onExportResult);
        paramEditor.addEventListener('keydown', onParamKeydown);

        return container;
    }

    // Load available tools from native host
    async function loadTools() {
        try {
            const response = await sendToNative({ method: 'list_mcp_tools' });
            if (response && Array.isArray(response)) {
                availableTools = response;
                populateToolSelect();
                updateConnectionStatus(true);
            }
        } catch (error) {
            console.error('[Playground] Failed to load tools:', error);
            updateConnectionStatus(false);
        }
    }

    function populateToolSelect() {
        toolSelect.innerHTML = '<option value="">Select a tool...</option>';
        availableTools.forEach(tool => {
            const option = document.createElement('option');
            option.value = tool.name;
            option.textContent = `${tool.name} ${tool.read_only_hint ? '📖' : '✏️'}`;
            toolSelect.appendChild(option);
        });
        toolSelect.disabled = false;
    }

    function updateConnectionStatus(connected) {
        isConnected = connected;
        const dot = statusIndicator;
        const text = connectionText;
        
        if (connected) {
            dot.classList.add('connected');
            dot.classList.remove('connecting');
            text.textContent = `${availableTools.length} tools available`;
            runButton.disabled = false;
        } else {
            dot.classList.remove('connected', 'connecting');
            text.textContent = 'Disconnected';
            runButton.disabled = true;
            toolSelect.disabled = true;
        }
    }

    function onToolChange() {
        const toolName = toolSelect.value;
        currentTool = availableTools.find(t => t.name === toolName);
        
        if (!currentTool) {
            paramEditor.value = '';
            schemaHint.style.display = 'none';
            toolDescription.textContent = '';
            return;
        }

        // Show schema hint
        const schema = currentTool.input_schema;
        let hint = `Schema: ${JSON.stringify(schema, null, 2).slice(0, 200)}...`;
        if (schema.properties) {
            const required = schema.required || [];
            const props = Object.entries(schema.properties).map(([k, v]) => {
                const req = required.includes(k) ? ' (required)' : ' (optional)';
                return `  "${k}"${req}: ${v.description || v.type || 'any'}`;
            }).join('\n');
            hint = `Parameters:\n${props}`;
        }
        schemaHint.textContent = hint;
        schemaHint.style.display = 'block';

        // Show description
        toolDescription.textContent = currentTool.description;

        // Pre-fill with example
        const example = generateExampleParams(schema);
        paramEditor.value = JSON.stringify(example, null, 2);
        paramEditor.classList.remove('placeholder');
    }

    function generateExampleParams(schema) {
        if (!schema || !schema.properties) return {};
        
        const example = {};
        for (const [key, prop] of Object.entries(schema.properties)) {
            switch (prop.type) {
                case 'string':
                    example[key] = prop.enum ? prop.enum[0] : (prop.default || `example_${key}`);
                    break;
                case 'number':
                case 'integer':
                    example[key] = prop.default !== undefined ? prop.default : 0;
                    break;
                case 'boolean':
                    example[key] = prop.default !== undefined ? prop.default : false;
                    break;
                case 'array':
                    example[key] = prop.default || [];
                    break;
                case 'object':
                    example[key] = prop.default || {};
                    break;
                default:
                    example[key] = prop.default || null;
            }
        }
        return example;
    }

    async function onRunTool() {
        if (!currentTool || !isConnected) return;

        let params;
        try {
            params = JSON.parse(paramEditor.value || '{}');
        } catch (e) {
            showResult({ error: `Invalid JSON: ${e.message}` }, true);
            return;
        }

        setRunningState(true);
        const startTime = Date.now();

        try {
            const response = await sendToNative({
                method: 'call_mcp_tool',
                params: {
                    tool_name: currentTool.name,
                    arguments: params
                }
            });

            const duration = Date.now() - startTime;
            const success = !response.error;
            
            showResult(response, !success);
            addToHistory(currentTool.name, params, response, duration, success);
            updateExportButtons(true);

        } catch (error) {
            const duration = Date.now() - startTime;
            showResult({ error: error.message }, true);
            addToHistory(currentTool.name, params, { error: error.message }, duration, false);
        } finally {
            setRunningState(false);
        }
    }

    function setRunningState(running) {
        const btn = runButton;
        const loader = btn.querySelector('.loading');
        const text = btn.querySelector('span:last-child');
        
        if (running) {
            btn.disabled = true;
            loader.style.display = 'inline-block';
            text.textContent = 'Running...';
        } else {
            btn.disabled = false;
            loader.style.display = 'none';
            text.textContent = 'Run Tool';
        }
    }

    function showResult(data, isError) {
        resultDisplay.classList.remove('empty');
        
        if (isError) {
            resultDisplay.innerHTML = `<span style="color:#f44336">Error: ${escapeHtml(JSON.stringify(data, null, 2))}</span>`;
        } else {
            resultDisplay.textContent = JSON.stringify(data, null, 2);
            highlightJson(resultDisplay);
        }
        
        executionMeta.style.display = 'flex';
        executionMeta.innerHTML = `
            <span>Tool: <strong>${currentTool?.name}</strong></span>
            <span>Time: ${Date.now() - (window._lastRunTime || Date.now())}ms</span>
            <span>Size: ${JSON.stringify(data).length} chars</span>
        `;
    }

    function highlightJson(element) {
        const json = element.textContent;
        const highlighted = json
            .replace(/("([^"\\]|\\.)*")\s*:/g, '<span class="json-key">$1</span>:')
            .replace(/:\s*("([^"\\]|\\.)*")/g, ': <span class="json-string">$1</span>')
            .replace(/\b(true|false)\b/g, '<span class="json-boolean">$1</span>')
            .replace(/\b(null)\b/g, '<span class="json-null">$1</span>')
            .replace(/\b(-?\d+\.?\d*)\b/g, '<span class="json-number">$1</span>');
        element.innerHTML = highlighted;
    }

    function addToHistory(toolName, params, result, duration, success) {
        const entry = {
            id: Date.now(),
            toolName,
            params,
            result,
            duration,
            success,
            timestamp: new Date().toISOString()
        };
        
        executionHistory.unshift(entry);
        if (executionHistory.length > 50) executionHistory.pop();
        
        renderHistory();
    }

    function renderHistory() {
        historyList.innerHTML = '';
        executionHistory.forEach((entry, index) => {
            const item = document.createElement('div');
            item.className = `history-item${index === 0 ? ' selected' : ''}`;
            item.dataset.id = entry.id;
            item.innerHTML = `
                <div class="history-item-tool">
                    <span class="history-item-status ${entry.success ? 'success' : 'error'}"></span>
                    ${entry.toolName}
                </div>
                <div class="history-item-time">
                    ${new Date(entry.timestamp).toLocaleTimeString()} • ${entry.duration}ms
                </div>
            `;
            item.addEventListener('click', () => loadHistoryEntry(entry));
            historyList.appendChild(item);
        });
        
        container.querySelector('.panel-header').textContent = `History (${executionHistory.length})`;
    }

    function loadHistoryEntry(entry) {
        // Update tool select
        toolSelect.value = entry.toolName;
        onToolChange();
        
        // Update params
        paramEditor.value = JSON.stringify(entry.params, null, 2);
        
        // Show result
        showResult(entry.result, !entry.success);
        
        // Update selection
        historyList.querySelectorAll('.history-item').forEach(el => {
            el.classList.toggle('selected', el.dataset.id == entry.id);
        });
    }

    function onClearResult() {
        resultDisplay.classList.add('empty');
        resultDisplay.textContent = 'Select a tool and click Run to see results';
        resultDisplay.innerHTML = 'Select a tool and click Run to see results';
        executionMeta.style.display = 'none';
        updateExportButtons(false);
    }

    function onCopyResult() {
        const text = resultDisplay.textContent;
        navigator.clipboard.writeText(text).then(() => {
            showToast('Copied to clipboard');
        });
    }

    function onExportResult() {
        const toolName = currentTool?.name;
        const params = paramEditor.value;
        const result = resultDisplay.textContent;
        
        const exports = {
            curl: generateCurl(toolName, params),
            javascript: generateJS(toolName, params),
            python: generatePython(toolName, params)
        };
        
        // Show modal with export options
        showExportModal(exports);
    }

    function generateCurl(toolName, params) {
        return `curl -X POST http://localhost:2828/mcp/tools/${toolName} \\
  -H "Content-Type: application/json" \\
  -d '${params}'`;
    }

    function generateJS(toolName, params) {
        return `// JavaScript (fetch)
async function call${toolName.replace(/_/g, '')}() {
  const response = await fetch('http://localhost:2828/mcp/tools/${toolName}', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(${params})
  });
  return response.json();
}`;
    }

    function generatePython(toolName, params) {
        return `# Python (requests)
import requests
import json

response = requests.post(
    'http://localhost:2828/mcp/tools/${toolName}',
    headers={'Content-Type': 'application/json'},
    json=${params}
)
print(response.json())`;
    }

    function showExportModal(exports) {
        const modal = document.createElement('div');
        modal.style.cssText = `
            position: fixed; top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(0,0,0,0.5); z-index: 10000;
            display: flex; align-items: center; justify-content: center;
        `;
        modal.innerHTML = `
            <div style="background: white; border-radius: 12px; padding: 24px; max-width: 600px; width: 90%; max-height: 80vh; overflow: auto;">
                <h3 style="margin: 0 0 16px;">Export Code</h3>
                <div style="display: flex; gap: 8px; margin-bottom: 16px;">
                    <button class="export-tab active" data-format="curl">cURL</button>
                    <button class="export-tab" data-format="javascript">JavaScript</button>
                    <button class="export-tab" data-format="python">Python</button>
                </div>
                <pre id="exportCode" style="background: #1e1e1e; color: #d4d4d4; padding: 16px; border-radius: 8px; overflow: auto; font-size: 12px; margin: 0;">${escapeHtml(exports.curl)}</pre>
                <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px;">
                    <button id="copyExport" class="toolbar-btn primary">📋 Copy</button>
                    <button id="closeExport" class="toolbar-btn">Close</button>
                </div>
            </div>
        `;
        
        document.body.appendChild(modal);
        
        modal.querySelectorAll('.export-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                modal.querySelectorAll('.export-tab').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                modal.querySelector('#exportCode').textContent = exports[btn.dataset.format];
            });
        });
        
        modal.querySelector('#copyExport').addEventListener('click', () => {
            navigator.clipboard.writeText(modal.querySelector('#exportCode').textContent);
            showToast('Copied!');
        });
        
        modal.querySelector('#closeExport').addEventListener('click', () => modal.remove());
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    }

    function onParamKeydown(e) {
        // Tab indentation
        if (e.key === 'Tab') {
            e.preventDefault();
            const start = e.target.selectionStart;
            const end = e.target.selectionEnd;
            e.target.value = e.target.value.substring(0, start) + '  ' + e.target.value.substring(end);
            e.target.selectionStart = e.target.selectionEnd = start + 2;
        }
    }

    function updateExportButtons(enabled) {
        container.querySelector('#copyBtn').disabled = !enabled;
        container.querySelector('#exportBtn').disabled = !enabled;
    }

    function showToast(message) {
        const toast = document.createElement('div');
        toast.textContent = message;
        toast.style.cssText = `
            position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
            background: #333; color: white; padding: 12px 24px; border-radius: 8px;
            z-index: 10001; font-size: 13px;
        `;
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 2000);
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Communication with background script (Firefox promise-based API).
    // Returns the native host's full frame (id/method/result/error) so that
    // tool-level errors surface as frame.error rather than transport errors.
    function sendToNative(message) {
        return browser.runtime.sendMessage({
            action: 'send_to_native',
            data: { id: `playground_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, ...message }
        }).then((response) => {
            if (response && response.success) {
                return response.result;
            }
            throw new Error((response && response.error) || 'Native communication failed');
        });
    }

    // True when a native frame represents a tool-level error.
    function frameHasError(response) {
        return Boolean(response && response.error);
    }

    // Public API
    window.MCPPlayground = {
        mount: function(targetElement) {
            const ui = createUI();
            targetElement.appendChild(ui);
            loadTools();
            return ui;
        },
        unmount: function() {
            if (container) container.remove();
        },
        setTools: function(tools) {
            availableTools = tools;
            populateToolSelect();
            updateConnectionStatus(true);
        }
    };

})();
/**
 * Agent Task Runner — local task execution loop for the Zen Agentic Extension.
 *
 * Consumer workflow pattern (from browser-use, Playwright MCP):
 *   task → observe page → plan steps → execute with HITL → stream progress → result
 *
 * This module orchestrates the loop:
 *   1. Observe: get page state (URL, title, text, interactive elements)
 *   2. Plan: use intent detection + local NLP to decide next action
 *   3. Execute: call content-script primitives (click, type, scroll, navigate)
 *   4. Stream: send progress events to sidebar for live UI updates
 *   5. HITL: request confirmation before destructive actions (click, type, navigate)
 *
 * All execution is local: no cloud LLM, no API keys, stdlib-only Python backend.
 */

// Task execution state
let currentTask = null;
let taskAbortController = null;

/**
 * Start an agent task. Streams progress events to the sidebar.
 * @param {string} taskDescription - Natural language task ("summarize this page", "fill the form", etc.)
 * @param {object} options - { maxSteps, autoConfirm, onStep, onDone, onError }
 */
async function runAgentTask(taskDescription, options = {}) {
    const {
        maxSteps = 10,
        autoConfirm = false,  // If false, destructive actions require user confirmation
        onStep = null,        // (step) => void
        onDone = null,        // (result) => void
        onError = null,       // (error) => void
    } = options;

    // Abort any existing task
    if (taskAbortController) {
        taskAbortController.abort();
    }
    taskAbortController = new AbortController();
    const signal = taskAbortController.signal;

    currentTask = {
        id: `task_${Date.now()}`,
        description: taskDescription,
        startedAt: Date.now(),
        steps: [],
        status: 'running',
    };

    try {
        // Step 1: Observe page
        const observation = await observePage(signal);
        currentTask.steps.push({ type: 'observe', observation, timestamp: Date.now() });
        if (onStep) onStep(currentTask.steps[currentTask.steps.length - 1]);

        // Step 2: Plan (use intent detection + keywords to decide action type)
        const plan = await planTask(taskDescription, observation, signal);
        currentTask.steps.push({ type: 'plan', plan, timestamp: Date.now() });
        if (onStep) onStep(currentTask.steps[currentTask.steps.length - 1]);

        // Step 3: Execute plan steps
        let result = null;
        for (let i = 0; i < Math.min(plan.steps.length, maxSteps); i++) {
            if (signal.aborted) {
                throw new Error('Task aborted');
            }

            const step = plan.steps[i];
            currentTask.steps.push({ type: 'execute_start', step, timestamp: Date.now() });
            if (onStep) onStep(currentTask.steps[currentTask.steps.length - 1]);

            // HITL: request confirmation for destructive actions
            if (!autoConfirm && isDestructiveAction(step.action)) {
                const confirmed = await requestUserConfirmation(step);
                if (!confirmed) {
                    currentTask.steps.push({ type: 'execute_cancelled', step, timestamp: Date.now() });
                    if (onStep) onStep(currentTask.steps[currentTask.steps.length - 1]);
                    continue;
                }
            }

            const stepResult = await executeStep(step, signal);
            currentTask.steps.push({ type: 'execute_done', step, result: stepResult, timestamp: Date.now() });
            if (onStep) onStep(currentTask.steps[currentTask.steps.length - 1]);

            // Accumulate result
            if (stepResult && stepResult.data) {
                result = stepResult.data;
            }
        }

        // Step 4: Finalize
        currentTask.status = 'done';
        currentTask.result = result;
        currentTask.completedAt = Date.now();

        if (onDone) onDone(currentTask);
        return currentTask;

    } catch (error) {
        currentTask.status = 'error';
        currentTask.error = error.message;
        currentTask.completedAt = Date.now();

        if (onError) onError(currentTask);
        throw error;
    } finally {
        taskAbortController = null;
    }
}

/**
 * Abort the current task.
 */
function abortAgentTask() {
    if (taskAbortController) {
        taskAbortController.abort();
        taskAbortController = null;
    }
    if (currentTask) {
        currentTask.status = 'aborted';
        currentTask.completedAt = Date.now();
    }
}

/**
 * Observe the current page state.
 */
async function observePage(signal) {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tabs.length) {
        throw new Error('No active tab');
    }

    const response = await browser.tabs.sendMessage(tabs[0].id, {
        action: 'agent_observe',
    });

    if (signal.aborted) throw new Error('Aborted');
    return response;
}

/**
 * Plan task execution based on description and page state.
 * Tries Ollama (local LLM) first, falls back to keyword-based planning.
 */
async function planTask(taskDescription, observation, signal) {
    // Try Ollama first if available
    let ollamaPlan = null;
    try {
        ollamaPlan = await planWithOllama(taskDescription, observation, signal);
    } catch (error) {
        console.log('[Zen Agentic] Ollama planning unavailable, using keyword fallback:', error.message);
    }

    if (ollamaPlan && signal.aborted === false) {
        return ollamaPlan;
    }

    // Fallback: keyword-based planning
    return planWithKeywords(taskDescription, observation, signal);
}

/**
 * Scan the page for form fields and plan per-field fill steps.
 * Called from executeStep when a form_filling step is encountered.
 */
async function planFormFilling(taskDescription, signal) {
    // Scan the page for form fields
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tabs.length) throw new Error('No active tab');

    const scan = await browser.tabs.sendMessage(tabs[0].id, {
        action: 'agent_form_scan',
    });

    if (signal.aborted) throw new Error('Aborted');

    if (!scan || !scan.fields || scan.fields.length === 0) {
        return [];
    }

    // Extract field-value pairs from the task description.
    // Supports patterns like:
    //   "fill name with John Doe"
    //   "set email to user@example.com"
    //   "type hello in the message box"
    const steps = [];
    const taskLower = taskDescription.toLowerCase();

    for (const field of scan.fields) {
        const fieldIdentifiers = [
            field.name,
            field.id,
            field.placeholder,
            field.label,
        ].filter(Boolean).map((s) => s.toLowerCase());

        // Try to find a value mentioned in the task for this field
        let value = null;
        for (const identifier of fieldIdentifiers) {
            // Pattern: "fill name with value" / "set email to value"
            const fillPattern = new RegExp(`(?:fill|set|enter|type)\\s+${identifier}\\s+(?:with|to|as)\\s+([^,.]+)`, 'i');
            const match = taskDescription.match(fillPattern);
            if (match) {
                value = match[1].trim();
                break;
            }

            // Pattern: "name: value"
            const colonPattern = new RegExp(`${identifier}\\s*:\\s*([^,.\\n]+)`, 'i');
            const colonMatch = taskDescription.match(colonPattern);
            if (colonMatch) {
                value = colonMatch[1].trim();
                break;
            }
        }

        if (value) {
            steps.push({
                action: 'agent_type',
                params: { text: value, field: field.name || field.id || field.placeholder || field.label },
                description: `Type "${value}" into ${field.label || field.name || field.placeholder || field.id}`,
            });
        }
    }

    return steps;
}

/**
 * Plan using Ollama local LLM (if installed and running).
 * Expects Ollama at http://localhost:11434 with a model like "llama3.2" or "mistral".
 */
async function planWithOllama(taskDescription, observation, signal) {
    const ollamaUrl = 'http://localhost:11434/api/generate';
    
    // Build prompt for task planning
    const prompt = `You are a browser automation planner. Given a task and page state, output a JSON array of steps.

Available actions:
- extract_page_content: { include_nlp: true, max_length: 500 }
- agent_click: { text: "element text or selector" }
- agent_type: { text: "value", field: "field name/placeholder" }
- agent_scroll: { direction: "up|down", amount: 1 }
- agent_navigate: { url: "https://..." }

Task: ${taskDescription}

Page state:
- URL: ${observation.url}
- Title: ${observation.title}
- Interactive elements: ${observation.elementCount}

Output ONLY a JSON array like:
[
  {"action": "extract_page_content", "params": {"include_nlp": true}, "description": "Summarize page"}
]

If the task cannot be done with available actions, output an empty array: []`;

    const response = await fetch(ollamaUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: 'llama3.2',  // Or any installed model
            prompt,
            stream: false,
        }),
        signal,
    });

    if (!response.ok) {
        throw new Error(`Ollama returned ${response.status}`);
    }

    const data = await response.json();
    const text = data.response?.trim() || '';
    
    // Extract JSON array from response
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
        throw new Error('No JSON array in Ollama response');
    }
    
    const steps = JSON.parse(jsonMatch[0]);
    
    // Validate steps
    if (!Array.isArray(steps) || steps.length === 0) {
        throw new Error('Ollama returned empty or invalid steps');
    }
    
    return {
        planner: 'ollama',
        steps: steps.map((s) => ({
            action: s.action,
            params: s.params || {},
            description: s.description || s.action,
        })),
        estimatedDuration: steps.length * 1000,
    };
}

/**
 * Fallback planner using keyword matching.
 */
async function planWithKeywords(taskDescription, observation, signal) {
    // Send to native host for intent detection
    const intentResponse = await browser.runtime.sendMessage({
        action: 'send_to_native',
        data: {
            id: `intent_${Date.now()}`,
            method: 'call_mcp_tool',
            params: {
                tool_name: 'get_page_analysis',
                arguments: {
                    text: observation.text,
                    query: taskDescription,
                },
            },
        },
    });

    if (signal.aborted) throw new Error('Aborted');

    const intent = intentResponse?.result?.intent || {};
    const taskLower = taskDescription.toLowerCase();

    // Keyword-based planning (local, no LLM)
    const steps = [];

    // Summarization task
    if (taskLower.includes('summarize') || taskLower.includes('summary') || taskLower.includes('tl;dr')) {
        steps.push({
            action: 'extract_page_content',
            params: { include_nlp: true, max_length: 500 },
            description: 'Extract and summarize page content',
        });
    }

    // Form filling task
    if (taskLower.includes('fill') || taskLower.includes('form') || taskLower.includes('input')) {
        steps.push({
            action: 'form_filling',
            params: {},
            description: 'Scan and fill form fields',
        });
    }

    // Click task
    if (taskLower.includes('click') || taskLower.includes('press') || taskLower.includes('submit')) {
        // Extract target from task description
        const clickMatch = taskDescription.match(/click (?:the )?["']?([^"']+)["']?/i);
        if (clickMatch) {
            steps.push({
                action: 'agent_click',
                params: { text: clickMatch[1] },
                description: `Click element matching "${clickMatch[1]}"`,
            });
        }
    }

    // Type task
    if (taskLower.includes('type') || taskLower.includes('enter') || taskLower.includes('write')) {
        const typeMatch = taskDescription.match(/type ["']([^"']+)["'] into (.+)/i);
        if (typeMatch) {
            steps.push({
                action: 'agent_type',
                params: { text: typeMatch[1], field: typeMatch[2] },
                description: `Type "${typeMatch[1]}" into ${typeMatch[2]}`,
            });
        }
    }

    // Navigate task
    if (taskLower.includes('go to') || taskLower.includes('navigate') || taskLower.includes('open')) {
        const urlMatch = taskDescription.match(/(?:go to|navigate to|open) (https?:\/\/[^\s]+)/i);
        if (urlMatch) {
            steps.push({
                action: 'agent_navigate',
                params: { url: urlMatch[1] },
                description: `Navigate to ${urlMatch[1]}`,
            });
        }
    }

    // Scroll task
    if (taskLower.includes('scroll')) {
        steps.push({
            action: 'agent_scroll',
            params: { direction: 'down', amount: 1 },
            description: 'Scroll down',
        });
    }

    // Extract links task
    if (taskLower.includes('extract link') || taskLower.includes('get link') || taskLower.includes('find link')) {
        steps.push({
            action: 'extract_page_content',
            params: { include_nlp: false, max_length: 5000 },
            description: 'Extract page content (links will be in the result)',
        });
    }

    // Find element task — use click as proxy (click resolves by text/selector)
    if (taskLower.includes('find element') || taskLower.includes('locate') || taskLower.includes('find the')) {
        const findMatch = taskDescription.match(/find (?:the )?["']?([^"']+)["']?/i);
        if (findMatch) {
            steps.push({
                action: 'agent_click',
                params: { text: findMatch[1] },
                description: `Locate and click element matching "${findMatch[1]}"`,
            });
        }
    }

    // Analyze structure task — use page analysis as proxy
    if (taskLower.includes('analyze structure') || taskLower.includes('page structure') || taskLower.includes('dom')) {
        steps.push({
            action: 'extract_page_content',
            params: { include_nlp: true, max_length: 2000 },
            description: 'Extract page content with NLP analysis (structure insights included)',
        });
    }

    // Fallback: extract page content
    if (steps.length === 0) {
        steps.push({
            action: 'extract_page_content',
            params: { include_nlp: true, max_length: 1000 },
            description: 'Extract page content',
        });
    }

    return {
        planner: 'keyword',
        intent,
        steps,
        estimatedDuration: steps.length * 1000,  // Rough estimate
    };
}

/**
 * Check if an action requires user confirmation (HITL).
 */
function isDestructiveAction(action) {
    const destructive = ['agent_click', 'agent_type', 'agent_navigate', 'form_filling'];
    return destructive.includes(action);
}

/**
 * Request user confirmation for a destructive action.
 * Sends a message to the sidebar, which shows the confirmation modal
 * and responds with the user's choice.
 */
async function requestUserConfirmation(step) {
    // Send confirmation request to sidebar and wait for response
    try {
        const response = await browser.runtime.sendMessage({
            from: 'background',
            type: 'agent_confirm_request',
            step: {
                action: step.action,
                description: step.description,
                params: step.params,
            },
        });

        // Sidebar responds with { confirmed: boolean }
        return response?.confirmed === true;
    } catch (error) {
        // If sidebar is not open or doesn't respond, deny by default (fail-safe)
        console.warn('[Zen Agentic] Confirmation request failed:', error);
        return false;
    }
}

/**
 * Execute a single step.
 */
async function executeStep(step, signal) {
    const { action, params } = step;

    try {
        let response;

        switch (action) {
            case 'agent_observe':
                response = await observePage(signal);
                break;

            case 'agent_click': {
                const tabs = await browser.tabs.query({ active: true, currentWindow: true });
                response = await browser.tabs.sendMessage(tabs[0].id, {
                    action: 'agent_click',
                    ...params,
                });
                break;
            }

            case 'agent_type': {
                const tabs = await browser.tabs.query({ active: true, currentWindow: true });
                response = await browser.tabs.sendMessage(tabs[0].id, {
                    action: 'agent_type',
                    ...params,
                });
                break;
            }

            case 'agent_scroll': {
                const tabs = await browser.tabs.query({ active: true, currentWindow: true });
                response = await browser.tabs.sendMessage(tabs[0].id, {
                    action: 'agent_scroll',
                    ...params,
                });
                break;
            }

            case 'agent_navigate': {
                const tabs = await browser.tabs.query({ active: true, currentWindow: true });
                response = await browser.tabs.sendMessage(tabs[0].id, {
                    action: 'navigate',
                    url: params.url,
                });
                break;
            }

            case 'extract_page_content': {
                response = await browser.runtime.sendMessage({
                    action: 'send_to_native',
                    data: {
                        id: `extract_${Date.now()}`,
                        method: 'call_mcp_tool',
                        params: {
                            tool_name: 'extract_page_content',
                            arguments: params,
                        },
                    },
                });
                response = response?.result;
                break;
            }

            case 'form_filling': {
                // Scan the page for form fields and generate per-field fill steps
                const taskDescription = currentTask?.description || '';
                const fillSteps = await planFormFilling(taskDescription, signal);

                if (fillSteps.length === 0) {
                    return {
                        success: false,
                        error: 'No form fields found or no values to fill',
                        timestamp: Date.now(),
                    };
                }

                // Execute each fill step
                const results = [];
                for (const fillStep of fillSteps) {
                    const result = await executeStep(fillStep, signal);
                    results.push(result);
                    if (!result.success) {
                        break;  // Stop on first failure
                    }
                }

                const allSuccess = results.every((r) => r.success);
                response = {
                    success: allSuccess,
                    filledCount: results.filter((r) => r.success).length,
                    totalCount: fillSteps.length,
                    results,
                };
                break;
            }

            default:
                throw new Error(`Unknown action: ${action}`);
        }

        if (signal.aborted) throw new Error('Aborted');

        return {
            success: !response?.error,
            data: response,
            timestamp: Date.now(),
        };

    } catch (error) {
        return {
            success: false,
            error: error.message,
            timestamp: Date.now(),
        };
    }
}

// Export for use by background.js
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { runAgentTask, abortAgentTask };
}
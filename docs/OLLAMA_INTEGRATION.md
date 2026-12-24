# Ollama Integration Guide

The Zen Agentic Extension can use a local LLM (via [Ollama](https://ollama.ai/)) for smarter task planning in the agent task runner.

## Why Ollama?

- **Local-first**: No cloud APIs, no API keys, no data leaves your machine
- **Better planning**: LLM understands natural language tasks better than keyword matching
- **Fallback-safe**: If Ollama isn't available, the agent falls back to keyword-based planning

## Setup

### 1. Install Ollama

**macOS:**
```bash
brew install ollama
```

**Linux:**
```bash
curl -fsSL https://ollama.ai/install.sh | sh
```

**Windows:**
Download from https://ollama.ai/download

### 2. Pull a model

```bash
ollama pull llama3.2
```

Other recommended models:
- `mistral` (faster, smaller)
- `phi3` (Microsoft's small model)
- `gemma:2b` (Google's small model)

### 3. Start Ollama

```bash
ollama serve
```

Ollama runs at `http://localhost:11434` by default.

## How It Works

When you submit a task in the Zen Agentic sidebar:

1. **Try Ollama first**: The agent sends the task + page state to Ollama
2. **LLM plans**: Ollama generates a JSON array of steps
3. **Fallback**: If Ollama is unavailable or fails, the agent uses keyword-based planning

The agent task runner logs which planner was used:
- `planner: "ollama"` — LLM planning succeeded
- `planner: "keyword"` — Fallback to keyword matching

## Example Tasks

With Ollama, these tasks work better:

**Without Ollama (keyword):**
> "Find the submit button and click it"
→ Keyword planner looks for "click" + extracts button text

**With Ollama (LLM):**
> "Fill out the login form with username 'test' and password 'pass123', then submit"
→ LLM understands the sequence: type username → type password → click submit

## Troubleshooting

**"Ollama planning unavailable" in console:**
- Check Ollama is running: `curl http://localhost:11434/api/tags`
- Verify a model is pulled: `ollama list`
- Check the model name in `agent-task-runner.js` (line ~180): `model: 'llama3.2'`

**Planning is slow:**
- Use a smaller model: `ollama pull phi3` and update the model name
- Or disable Ollama planning entirely (see below)

**Ollama not found:**
- Ensure Ollama is in your PATH
- Or set the full URL in `agent-task-runner.js`: `const ollamaUrl = 'http://127.0.0.1:11434/api/generate'`

## Disabling Ollama Planning

If you prefer keyword-only planning, edit `webextension/agent-task-runner.js`:

```javascript
async function planTask(taskDescription, observation, signal) {
    // Skip Ollama, go straight to keyword planning
    return planWithKeywords(taskDescription, observation, signal);
}
```

## Custom Models

To use a different model, edit `webextension/agent-task-runner.js` line ~180:

```javascript
body: JSON.stringify({
    model: 'your-model-name',  // Change this
    prompt,
    stream: false,
}),
```

Then pull the model:
```bash
ollama pull your-model-name
```

## Advanced: Custom Prompts

The planning prompt is in `planWithOllama()` (line ~160). You can customize it to:
- Add more actions
- Change the output format
- Include more page context

Example: Add a "wait" action:
```javascript
const prompt = `...
Available actions:
- wait: { milliseconds: 1000 }
...`;
```

Then implement the handler in `executeStep()`.

---

**Version**: 0.2.0  
**Last updated**: 2026-12-25  
**Ollama version**: Tested with 0.1.x
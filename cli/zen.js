#!/usr/bin/env node
/**
 * zen — token-efficient CLI for the Zen Agentic native host.
 *
 * Designed for AI agents: compact output, no schemas in context,
 * meaningful exit codes. Pair with skills/zen-browser-cli.md.
 *
 * Usage:
 *   zen ping                              Host health check            -> exit 0/1
 *   zen tools                             Compact tool list (names only)
 *   zen schema <tool>                     Full JSON schema for one tool
 *   zen extract [max-chars]               Extract + analyze page content
 *   zen analyze                           Full page analysis (NLP+structure)
 *   zen links [internal|external|all]     List page links
 *   zen search <query>                    Search page text
 *   zen text                              Clean page text
 *   zen tab                               Current tab info
 *   zen snapshot [max-depth]              DOM snapshot with UIDs
 *   zen store <file|->                    Store document in RAG (stdin or file)
 *   zen ask <query> [top-k]               Query RAG store
 *   zen eval <js>                         Evaluate script (HITL-gated in browser)
 *   zen click <uid>                       Click element by UID
 *   zen scroll [up|down] [amount]         Scroll page
 *   zen resources                         List MCP resources
 *   zen read-resource <uri> [dom-state-json]  Read a resource
 *   zen prompts                           List MCP prompt templates
 *   zen prompt <name> [args-json]         Render a prompt template
 *
 * Env:
 *   ZEN_AGENTIC_NATIVE   Path to native host binary (auto-detected otherwise)
 *
 * Exit codes: 0 ok | 1 host/tool error | 2 usage error
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Reuse the built SDK when present; fall back to a helpful message.
const SDK_DIST = path.resolve(__dirname, '..', 'sdk', 'dist');
let ZenAgenticClient;
try {
    ({ ZenAgenticClient } = require(SDK_DIST));
} catch {
    console.error('zen: SDK not built. Run: cd sdk && npm install && npx tsc -p tsconfig.json');
    process.exit(2);
}

const MAX_INLINE = 4000; // truncate long outputs to keep agent context small

function out(text) {
    const s = String(text);
    if (s.length > MAX_INLINE) {
        console.log(s.slice(0, MAX_INLINE));
        console.log(`... [truncated ${s.length - MAX_INLINE} chars]`);
    } else {
        console.log(s);
    }
}

function fail(msg) {
    console.error(`zen: ${msg}`);
    process.exit(1);
}

function usage(msg) {
    if (msg) console.error(`zen: ${msg}`);
    console.error(`usage: zen ping|tools|schema <tool>|extract|analyze|links|search <q>|text|tab|snapshot|store <file|->|ask <q>|eval <js>|click <uid>|scroll|resources|read-resource <uri> [dom-state-json]|prompts|prompt <name> [args-json]`);
    process.exit(2);
}

function readArg(index) {
    const args = process.argv.slice(2);
    return index < args.length ? args[index] : undefined;
}

function parseJson(s, what) {
    try {
        return JSON.parse(s);
    } catch (e) {
        fail(`invalid ${what} JSON: ${e.message}`);
    }
}

async function main() {
    const cmd = readArg(0);
    if (!cmd) usage();

    const client = new ZenAgenticClient();
    client.start();

    try {
        switch (cmd) {
            case 'ping': {
                const ok = await client.ping();
                console.log(ok ? 'ok' : 'no response');
                process.exitCode = ok ? 0 : 1;
                break;
            }

            case 'tools': {
                const tools = await client.listTools();
                for (const t of tools) {
                    console.log(`${t.read_only_hint ? 'r' : 'w'} ${t.name}`);
                }
                break;
            }

            case 'schema': {
                const name = readArg(1);
                if (!name) usage('schema requires a tool name');
                const tools = await client.listTools();
                const tool = tools.find((t) => t.name === name);
                if (!tool) fail(`unknown tool: ${name}`);
                console.log(JSON.stringify(tool.input_schema));
                break;
            }

            case 'extract': {
                const maxChars = parseInt(readArg(1) || '4000', 10);
                const result = await client.extractPageContent({ include_nlp: true, max_length: maxChars });
                out(typeof result === 'string' ? result : JSON.stringify(result, null, 1));
                break;
            }

            case 'analyze': {
                const result = await client.callToolJson('get_page_analysis', {});
                out(typeof result === 'string' ? result : JSON.stringify(result, null, 1));
                break;
            }

            case 'links': {
                const linkType = readArg(1) || 'all';
                const result = await client.callToolJson('extract_links', {
                    link_type: ['internal', 'external', 'all'].includes(linkType) ? linkType : 'all',
                    include_text: true,
                });
                out(typeof result === 'string' ? result : JSON.stringify(result, null, 1));
                break;
            }

            case 'search': {
                const query = readArg(1);
                if (!query) usage('search requires a query');
                const result = await client.callToolJson('search_page_content', { query });
                out(typeof result === 'string' ? result : JSON.stringify(result, null, 1));
                break;
            }

            case 'text': {
                const result = await client.callToolJson('extract_text_content', {
                    remove_ads: true,
                    remove_navigation: true,
                });
                out(typeof result === 'string' ? result : JSON.stringify(result, null, 1));
                break;
            }

            case 'tab': {
                const result = await client.callToolJson('get_tab_info', {});
                out(typeof result === 'string' ? result : JSON.stringify(result, null, 1));
                break;
            }

            case 'snapshot': {
                const maxDepth = parseInt(readArg(1) || '10', 10);
                const result = await client.takeSnapshot({ max_depth: maxDepth });
                out(typeof result === 'string' ? result : JSON.stringify(result, null, 1));
                break;
            }

            case 'store': {
                const source = readArg(1);
                if (!source) usage('store requires a file path or - for stdin');
                let content;
                if (source === '-') {
                    content = fs.readFileSync(0, 'utf8');
                } else {
                    if (!fs.existsSync(source)) fail(`file not found: ${source}`);
                    content = fs.readFileSync(source, 'utf8');
                }
                if (!content.trim()) fail('empty document');
                const result = await client.storeDocument({ content });
                out(JSON.stringify(result));
                break;
            }

            case 'ask': {
                const query = readArg(1);
                if (!query) usage('ask requires a query');
                const topK = parseInt(readArg(2) || '5', 10);
                const result = await client.ragQuery({ query, top_k: topK });
                out(JSON.stringify(result, null, 1));
                break;
            }

            case 'eval': {
                const script = readArg(1);
                if (!script) usage('eval requires JavaScript code');
                const result = await client.callToolJson('evaluate_script', { script });
                out(JSON.stringify(result));
                break;
            }

            case 'click': {
                const uid = readArg(1);
                if (!uid) usage('click requires a uid');
                const result = await client.callToolJson('click_by_uid', { uid });
                out(JSON.stringify(result));
                break;
            }

            case 'scroll': {
                const direction = ['up', 'down'].includes(readArg(1)) ? readArg(1) : 'down';
                const amount = parseInt(readArg(2) || '500', 10);
                const result = await client.callToolJson('scroll_page', { direction, amount });
                out(JSON.stringify(result));
                break;
            }

            case 'resources': {
                const resources = await client.listResources();
                for (const r of resources) {
                    console.log(`${r.uri}\t${r.mime_type}\t${r.description}`);
                }
                break;
            }

            case 'read-resource': {
                const uri = readArg(1);
                if (!uri) usage('read-resource requires a uri');
                const domStateJson = readArg(2);
                const domState = domStateJson ? parseJson(domStateJson, 'dom-state') : {};
                const result = await client.readResource(uri, domState);
                out(typeof result.content === 'string' ? result.content : JSON.stringify(result, null, 1));
                break;
            }

            case 'prompts': {
                const prompts = await client.listPrompts();
                for (const p of prompts) {
                    const args = p.arguments.map((a) => a.name).join(', ');
                    console.log(`${p.name}\t(${args})\t${p.description}`);
                }
                break;
            }

            case 'prompt': {
                const name = readArg(1);
                if (!name) usage('prompt requires a name');
                const argsJson = readArg(2);
                const args = argsJson ? parseJson(argsJson, 'arguments') : {};
                const messages = await client.getPrompt(name, args);
                for (const m of messages) {
                    console.log(`[${m.role}]`);
                    console.log(m.content);
                }
                break;
            }

            default:
                usage(`unknown command: ${cmd}`);
        }
    } finally {
        await client.close();
    }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
#!/usr/bin/env node
/**
 * zen-agentic-sdk CLI
 *
 * Usage:
 *   zen-agentic-sdk ping                     Health-check the native host
 *   zen-agentic-sdk tools                    List all MCP tools
 *   zen-agentic-sdk call <tool> [json-args]  Call a tool with JSON arguments
 *   zen-agentic-sdk generate-types           Print TypeScript types for all tools
 */
import { ZenAgenticClient } from './client';
import { generateToolTypes } from './generate-types';

const args = process.argv.slice(2);
const command = args[0];

function usage(): never {
    console.error(`zen-agentic-sdk — TypeScript SDK CLI for the Zen Agentic native host

Usage:
  zen-agentic-sdk ping                     Health-check the native host
  zen-agentic-sdk tools                    List all MCP tools (names + descriptions)
  zen-agentic-sdk tools --schemas          List tools with full JSON schemas
  zen-agentic-sdk call <tool> [json-args]  Call a tool (args as JSON string)
  zen-agentic-sdk generate-types           Print generated TypeScript types

Environment:
  ZEN_AGENTIC_NATIVE   Path to the zen-agentic-native binary
                       (default: ../native-host/target/release/zen-agentic-native)

Examples:
  zen-agentic-sdk call extract_page_content '{"query":"summarize","include_nlp":true}'
  zen-agentic-sdk call store_document '{"text":"Zen Browser is privacy-focused"}'
  zen-agentic-sdk call execute_rag_query '{"query":"privacy","top_k":3}'
`);
    process.exit(2);
}

async function main(): Promise<void> {
    if (!command || command === 'help' || command === '--help') usage();

    const client = new ZenAgenticClient();

    try {
        switch (command) {
            case 'ping': {
                const ok = await client.ping();
                console.log(ok ? 'pong' : 'unexpected response');
                process.exit(ok ? 0 : 1);
                break;
            }

            case 'tools': {
                const tools = await client.listTools();
                const showSchemas = args.includes('--schemas');
                for (const tool of tools) {
                    console.log(`\n${tool.name}${tool.read_only_hint ? ' (read-only)' : ''}`);
                    console.log(`  ${tool.description}`);
                    if (showSchemas) {
                        console.log(JSON.stringify(tool.input_schema, null, 2));
                    }
                }
                console.log(`\n${tools.length} tools`);
                break;
            }

            case 'call': {
                const toolName = args[1];
                if (!toolName) usage();
                let toolArgs: Record<string, unknown> = {};
                if (args[2]) {
                    try {
                        toolArgs = JSON.parse(args[2]);
                    } catch (err) {
                        console.error(`Invalid JSON arguments: ${(err as Error).message}`);
                        process.exit(2);
                    }
                }
                const response = await client.callTool(toolName as never, toolArgs as never);
                for (const content of response.content) {
                    if (content.type === 'text') {
                        console.log(content.text);
                    } else if (content.type === 'image') {
                        console.log(`[image ${content.mime_type}, ${content.data.length} chars base64]`);
                    } else {
                        console.log(`[resource ${content.uri}]`);
                    }
                }
                break;
            }

            case 'generate-types': {
                const tools = await client.listTools();
                console.log(generateToolTypes(tools));
                break;
            }

            default:
                usage();
        }
    } finally {
        await client.close();
    }
}

main().catch((err) => {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
});
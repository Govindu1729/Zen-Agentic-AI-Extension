/**
 * Typed client for the Zen Agentic native host.
 *
 * Wraps the native-messaging transport with typed methods for every MCP
 * tool plus host-level methods (ping, screen capture, webdriver).
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { NativeTransport } from './transport';
import {
    MCPTool,
    MCPToolResponse,
    MCPResource,
    MCPResourceResult,
    MCPrompt,
    MCPromptMessage,
    ToolArgumentMap,
    ToolName,
    ZenAgenticClientOptions,
} from './types';

/** Resolve the native host binary path. */
export function resolveBinaryPath(explicit?: string): string {
    if (explicit) return explicit;

    const fromEnv = process.env.ZEN_AGENTIC_NATIVE;
    if (fromEnv) return fromEnv;

    // Default: repo layout — sdk/ is a sibling of native-host/
    const candidates = [
        resolve(__dirname, '..', '..', 'native-host', 'target', 'release',
            process.platform === 'win32' ? 'zen-agentic-native.exe' : 'zen-agentic-native'),
        resolve(__dirname, '..', 'target', 'release',
            process.platform === 'win32' ? 'zen-agentic-native.exe' : 'zen-agentic-native'),
    ];
    for (const candidate of candidates) {
        if (existsSync(candidate)) return candidate;
    }

    throw new Error(
        'zen-agentic-native binary not found. Set ZEN_AGENTIC_NATIVE or pass binaryPath. ' +
        'Build it with: cd native-host && cargo build --release'
    );
}

export class ZenAgenticClient {
    private readonly transport: NativeTransport;
    private readonly opts: ZenAgenticClientOptions;

    constructor(options: ZenAgenticClientOptions = {}) {
        this.opts = options;
        this.transport = new NativeTransport({
            binaryPath: resolveBinaryPath(options.binaryPath),
            timeoutMs: options.timeoutMs,
            spawn: options.spawn as never,
        });
    }

    /** Start the underlying host process. */
    start(): void {
        this.transport.start();
    }

    /** Stop the host process. */
    async close(): Promise<void> {
        this.transport.close();
    }

    // ------------------------------------------------------------
    // Host-level methods
    // ------------------------------------------------------------

    /** Health check. Resolves true if the host responds to ping. */
    async ping(): Promise<boolean> {
        const result = await this.transport.request('ping');
        return Boolean((result as { pong?: boolean })?.pong);
    }

    /** List all MCP tools with their JSON schemas. */
    async listTools(): Promise<MCPTool[]> {
        const result = await this.transport.request('list_mcp_tools');
        return result as MCPTool[];
    }

    /** List all MCP resources. */
    async listResources(): Promise<MCPResource[]> {
        const result = await this.transport.request('list_mcp_resources');
        return result as MCPResource[];
    }

    /**
     * Read a resource. Pass domState to supply live page context
     * (url, title, text, elements) so the host can return current-tab data.
     */
    async readResource(
        uri: string,
        domState?: unknown,
    ): Promise<MCPResourceResult> {
        const result = await this.transport.request('read_resource', {
            uri,
            dom_state: domState ?? {},
        });
        return result as MCPResourceResult;
    }

    /** List all MCP prompt templates. */
    async listPrompts(): Promise<MCPrompt[]> {
        const result = await this.transport.request('list_mcp_prompts');
        return result as MCPrompt[];
    }

    /** Render a prompt template with arguments. */
    async getPrompt(
        name: string,
        arguments_: Record<string, unknown> = {},
    ): Promise<MCPromptMessage[]> {
        const result = await this.transport.request('get_prompt', {
            name,
            arguments: arguments_,
        });
        return result as MCPromptMessage[];
    }

    /** Check screen capture permission (macOS). */
    async checkScreenCapturePermission(): Promise<boolean> {
        const result = await this.transport.request('check_screen_capture_permission');
        return Boolean((result as { has_permission?: boolean })?.has_permission);
    }

    /** Initialize screen capture. Returns platform and permission state. */
    async initScreenCapture(): Promise<{ initialized: boolean; has_permission: boolean; platform: string }> {
        return (await this.transport.request('init_screen_capture')) as never;
    }

    // ------------------------------------------------------------
    // Generic MCP tool invocation (typed via ToolArgumentMap)
    // ------------------------------------------------------------

    /** Call any MCP tool by name with typed arguments. */
    async callTool<N extends ToolName>(name: N, args: ToolArgumentMap[N]): Promise<MCPToolResponse> {
        const result = await this.transport.request('call_mcp_tool', {
            tool_name: name,
            arguments: args,
        });
        const response = result as MCPToolResponse;
        if (response?.error) {
            throw new Error(`Tool ${name} failed: ${response.error}`);
        }
        return response;
    }

    /**
     * Call a tool and parse the first text content block as JSON.
     * Most tools return pretty-printed JSON in their text content.
     */
    async callToolJson<N extends ToolName>(name: N, args: ToolArgumentMap[N]): Promise<unknown> {
        const response = await this.callTool(name, args);
        const text = response.content.find((c) => c.type === 'text');
        if (!text || text.type !== 'text') {
            throw new Error(`Tool ${name} returned no text content`);
        }
        try {
            return JSON.parse(text.text);
        } catch {
            return text.text; // not JSON — return raw
        }
    }

    // ------------------------------------------------------------
    // Convenience wrappers for common tools
    // ------------------------------------------------------------

    /** Extract and analyze page content (NLP: sentiment, entities, intent). */
    async extractPageContent(args: ToolArgumentMap['extract_page_content']) {
        return this.callToolJson('extract_page_content', args);
    }

    /** Get combined page analysis (sentiment + entities + intent). */
    async getPageAnalysis(args: ToolArgumentMap['get_page_analysis']) {
        return this.callToolJson('get_page_analysis', args);
    }

    /** Store a document in the local RAG vector store. */
    async storeDocument(args: ToolArgumentMap['store_document']) {
        return this.callToolJson('store_document', args);
    }

    /** Query the local RAG store by semantic similarity. */
    async ragQuery(args: ToolArgumentMap['execute_rag_query']) {
        return this.callToolJson('execute_rag_query', args);
    }

    /** Capture a DOM snapshot with UIDs for interactive elements. */
    async takeSnapshot(args: ToolArgumentMap['take_snapshot'] = {}) {
        return this.callToolJson('take_snapshot', args);
    }
}
/**
 * Zen Agentic SDK — types mirroring the Rust native host's IPC and MCP surfaces.
 */

// ============================================================
// Native messaging protocol types (mirrors native-host/src/ipc.rs)
// ============================================================

/** Wire format: { id, method, params?, result?, error? } */
export interface NativeMessage {
    id: string;
    method: string;
    params?: unknown;
    result?: unknown;
    error?: MessageError | null;
}

export interface MessageError {
    code: number;
    message: string;
}

/** Error thrown when the host returns an error response. */
export class NativeHostError extends Error {
    readonly code: number;

    constructor(code: number, message: string) {
        super(message);
        this.name = 'NativeHostError';
        this.code = code;
    }
}

// ============================================================
// MCP types (mirrors native-host/src/mcp_server.rs)
// ============================================================

export interface MCPTool {
    name: string;
    description: string;
    input_schema: JSONSchema;
    read_only_hint: boolean;
}

export interface JSONSchema {
    type?: string;
    properties?: Record<string, JSONSchemaProperty>;
    required?: string[];
    [key: string]: unknown;
}

export interface JSONSchemaProperty {
    type?: string;
    description?: string;
    enum?: unknown[];
    default?: unknown;
    minimum?: number;
    maximum?: number;
    [key: string]: unknown;
}

/** MCP tool call response envelope. */
export interface MCPToolResponse {
    content: MCPContent[];
    error?: string | null;
}

export type MCPContent =
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mime_type: string }
    | { type: 'resource'; uri: string; mime_type: string; data: unknown };

/** MCP resource definition (mirrors native-host/src/mcp_server.rs MCPResource). */
export interface MCPResource {
    uri: string;
    name: string;
    description: string;
    mime_type: string;
}

/** MCP prompt template definition (mirrors native-host/src/mcp_server.rs MCPrompt). */
export interface MCPrompt {
    name: string;
    description: string;
    arguments: MCPromptArgument[];
}

export interface MCPromptArgument {
    name: string;
    description?: string;
    required?: boolean;
}

/** Rendered prompt message returned by getPrompt. */
export interface MCPromptMessage {
    role: string;
    content: string;
}

/** Result of readResource. */
export interface MCPResourceResult {
    uri: string;
    content: string;
    mimeType: string;
}

// ============================================================
// Typed argument/result types for each tool
// ============================================================

export interface TakeSnapshotArgs {
    include_images?: boolean;
    max_depth?: number;
}

export interface ClickByUidArgs {
    uid: string;
    button?: 'left' | 'middle' | 'right';
}

export interface EvaluateScriptArgs {
    script: string;
    await_promise?: boolean;
}

export interface ListNetworkRequestsArgs {
    filter_url?: string;
    filter_method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
    include_body?: boolean;
}

export interface GetScreenCaptureArgs {
    format?: 'jpeg' | 'webp' | 'png';
    quality?: number;
}

export interface ExtractPageContentArgs {
    include_nlp?: boolean;
    max_length?: number;
}

export interface SearchPageContentArgs {
    query: string;
    context_length?: number;
    use_regex?: boolean;
}

export interface ExtractLinksArgs {
    include_text?: boolean;
    link_type?: string;
}

export interface AnalyzePageStructureArgs {
    include_elements?: boolean;
}

export interface FormFillingArgs {
    form_selector?: string;
}

export interface GetTabInfoArgs {
    include_cookies?: boolean;
    include_history?: boolean;
}

export interface ExtractTextContentArgs {
    remove_ads?: boolean;
    remove_navigation?: boolean;
}

export interface FindElementArgs {
    selector?: string;
    search_text?: string;
    search_xpath?: string;
}

export interface ScrollPageArgs {
    direction?: 'up' | 'down';
    amount?: number;
}

export interface ScrollToElementArgs {
    selector: string;
    behavior?: 'smooth' | 'instant' | 'auto';
}

export interface GetComputedStyleArgs {
    selector: string;
    properties?: string[];
}

export interface ExecuteRagQueryArgs {
    query: string;
    top_k?: number;
    context?: string;
}

export interface StoreDocumentArgs {
    content: string;
    metadata?: Record<string, unknown>;
}

export interface GetPageAnalysisArgs {
    analysis_types?: string[];
}

/** Maps tool name -> argument type. */
export interface ToolArgumentMap {
    take_snapshot: TakeSnapshotArgs;
    click_by_uid: ClickByUidArgs;
    evaluate_script: EvaluateScriptArgs;
    list_network_requests: ListNetworkRequestsArgs;
    get_screen_capture: GetScreenCaptureArgs;
    extract_page_content: ExtractPageContentArgs;
    search_page_content: SearchPageContentArgs;
    extract_links: ExtractLinksArgs;
    analyze_page_structure: AnalyzePageStructureArgs;
    form_filling: FormFillingArgs;
    get_tab_info: GetTabInfoArgs;
    extract_text_content: ExtractTextContentArgs;
    find_element: FindElementArgs;
    scroll_page: ScrollPageArgs;
    scroll_to_element: ScrollToElementArgs;
    get_computed_styles: GetComputedStyleArgs;
    execute_rag_query: ExecuteRagQueryArgs;
    store_document: StoreDocumentArgs;
    get_page_analysis: GetPageAnalysisArgs;
}

export type ToolName = keyof ToolArgumentMap;

// ============================================================
// SDK options
// ============================================================

export interface ZenAgenticClientOptions {
    /**
     * Path to the zen-agentic-native binary.
     * If omitted, resolved via: ZEN_AGENTIC_NATIVE env var, then the
     * default release build location relative to this package.
     */
    binaryPath?: string;
    /** Per-request timeout in milliseconds (default 15000). */
    timeoutMs?: number;
    /** Inject a custom spawn (for testing). */
    spawn?: (command: string, args: string[]) => ChildProcessLike;
}

/** Minimal child-process shape used by the transport (node:child_process compatible). */
export interface ChildProcessLike {
    stdin: NodeJS.WritableStream;
    stdout: NodeJS.ReadableStream;
    stderr: NodeJS.ReadableStream;
    on(event: 'exit' | 'error', listener: (...args: unknown[]) => void): unknown;
    kill(): unknown;
}
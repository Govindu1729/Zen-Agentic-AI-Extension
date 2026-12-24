# Zen Agentic SDK — TypeScript Client

TypeScript SDK for the Zen Agentic Extension native host. Typed MCP client over the WebExtensions native-messaging protocol (4-byte little-endian length prefix + UTF-8 JSON over stdin/stdout).

## Install

```bash
npm install @zen-agentic/sdk
```

Or from the repo:

```bash
cd sdk && npm install && npm run build
```

## Quick start

```typescript
import { ZenAgenticClient } from '@zen-agentic/sdk';

const client = new ZenAgenticClient();
client.start();

// Health check
console.log(await client.ping()); // true

// Typed tool call
const analysis = await client.extractPageContent({
    include_nlp: true,
    max_length: 4000,
});

// RAG round-trip (local vector store, no cloud)
await client.storeDocument({ content: 'Zen Browser is privacy-focused' });
const results = await client.ragQuery({ query: 'privacy', top_k: 3 });

// Generic typed dispatch
const snapshot = await client.callToolJson('take_snapshot', { max_depth: 5 });

await client.close();
```

## Binary resolution

The SDK finds the native host binary in this order:

1. `binaryPath` option passed to the constructor
2. `ZEN_AGENTIC_NATIVE` environment variable
3. `../native-host/target/release/zen-agentic-native` relative to the package

Build it first:

```bash
cd native-host && cargo build --release
```

## API

### Client methods

| Method | Description |
|---|---|
| `ping()` | Health check |
| `listTools()` | All 19 MCP tools with JSON schemas |
| `callTool(name, args)` | Call any tool, get raw `MCPToolResponse` |
| `callToolJson(name, args)` | Call any tool, parse text content as JSON |
| `extractPageContent(args)` | NLP analysis (sentiment, entities, intent) |
| `getPageAnalysis(args)` | Combined page analysis |
| `storeDocument(args)` | Store document in local RAG store |
| `ragQuery(args)` | Semantic query over stored documents |
| `takeSnapshot(args)` | DOM snapshot with element UIDs |
| `checkScreenCapturePermission()` | macOS screen capture permission |
| `initScreenCapture()` | Initialize capture, get platform info |

### Type generation

Generate TypeScript interfaces from the live tool schemas:

```bash
npx zen-agentic-sdk generate-types > zen-tools.d.ts
```

Or programmatically:

```typescript
import { ZenAgenticClient, generateToolTypes } from '@zen-agentic/sdk';

const client = new ZenAgenticClient();
const tools = await client.listTools();
const ts = generateToolTypes(tools);
// -> export interface TakeSnapshotArgs { ... }
// -> export type ZenToolCall = | { tool: 'take_snapshot'; args: TakeSnapshotArgs } | ...
```

### CLI

```bash
npx zen-agentic-sdk ping
npx zen-agentic-sdk tools [--schemas]
npx zen-agentic-sdk call extract_page_content '{"include_nlp":true}'
npx zen-agentic-sdk generate-types
```

## Tools (19)

**Read-only**: `take_snapshot`, `list_network_requests`, `get_screen_capture`, `extract_page_content`, `search_page_content`, `extract_links`, `analyze_page_structure`, `get_tab_info`, `extract_text_content`, `find_element`, `get_computed_styles`, `get_page_analysis`

**Interactive** (HITL-gated in the browser): `click_by_uid`, `evaluate_script`, `form_filling`, `scroll_page`, `scroll_to_element`

**RAG** (local): `store_document`, `execute_rag_query`

## Architecture

```
Your Node.js app
    |  typed methods (ZenAgenticClient)
    v
NativeTransport (length-prefixed JSON framing)
    |  stdin/stdout
    v
zen-agentic-native (Rust binary)
    |  routes to
    v
MCPServer (19 tools) + MlBridge (Python NLP/RAG)
```

The SDK speaks the exact same protocol as the browser extension's background script, so anything the extension can do, your Node.js app can do — headlessly.

## Testing

```bash
cd sdk
npm install
npx tsc -p tsconfig.json
node test/run.js
```

Tests run against the real native host binary when available (9 tests: framing, tool catalog, RAG roundtrip, error handling, type generation).

## License

MIT
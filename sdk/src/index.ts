/**
 * @zen-agentic/sdk — TypeScript SDK for the Zen Agentic Extension native host.
 *
 * @example
 * ```typescript
 * import { ZenAgenticClient } from '@zen-agentic/sdk';
 *
 * const client = new ZenAgenticClient();
 * client.start();
 *
 * // Typed tool call
 * const analysis = await client.extractPageContent({
 *     query: 'summarize this page',
 *     include_nlp: true,
 * });
 *
 * // RAG round-trip
 * await client.storeDocument({ text: 'Zen Browser is privacy-focused' });
 * const results = await client.ragQuery({ query: 'privacy', top_k: 3 });
 *
 * await client.close();
 * ```
 */
export { ZenAgenticClient, resolveBinaryPath } from './client';
export { NativeTransport } from './transport';
export { generateToolTypes, generateToolInterface, toolNameToInterface, isKnownTool } from './generate-types';
export * from './types';
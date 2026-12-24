/**
 * SDK tests — run with: node test/run.js
 * Uses the real native host binary when available; otherwise skips live tests.
 */
const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { resolve } = require('node:path');

const ROOT = resolve(__dirname, '..', '..');
const BINARY = resolve(ROOT, 'native-host', 'target', 'release',
    process.platform === 'win32' ? 'zen-agentic-native.exe' : 'zen-agentic-native');

const { ZenAgenticClient } = require('../dist/client');
const { NativeTransport } = require('../dist/transport');
const { generateToolTypes, toolNameToInterface } = require('../dist/generate-types');

let passed = 0;
let failed = 0;
let skipped = 0;

async function check(name, fn) {
    try {
        await fn();
        passed++;
        console.log(`  [PASS] ${name}`);
    } catch (err) {
        failed++;
        console.log(`  [FAIL] ${name}: ${err.message}`);
    }
}

function skip(name, reason) {
    skipped++;
    console.log(`  [SKIP] ${name}: ${reason}`);
}

async function main() {
    console.log('=== Zen Agentic SDK tests ===\n');

    // --- Pure unit tests (no host needed) ---

    await check('toolNameToInterface converts snake_case', () => {
        if (toolNameToInterface('click_by_uid') !== 'ClickByUidArgs') {
            throw new Error(`got ${toolNameToInterface('click_by_uid')}`);
        }
        if (toolNameToInterface('execute_rag_query') !== 'ExecuteRagQueryArgs') {
            throw new Error(`got ${toolNameToInterface('execute_rag_query')}`);
        }
    });

    await check('generateToolTypes produces valid TS structure', () => {
        const tools = [{
            name: 'test_tool',
            description: 'A test tool',
            input_schema: {
                type: 'object',
                properties: {
                    required_str: { type: 'string', description: 'required' },
                    opt_num: { type: 'integer', default: 5 },
                    choice: { type: 'string', enum: ['a', 'b'] },
                },
                required: ['required_str'],
            },
            read_only_hint: true,
        }];
        const ts = generateToolTypes(tools);
        if (!ts.includes('export interface TestToolArgs')) throw new Error('missing interface');
        if (!ts.includes('required_str: string')) throw new Error('missing required prop');
        if (!ts.includes('opt_num?: number')) throw new Error('missing optional prop');
        if (!ts.includes('"a" | "b"')) throw new Error('missing enum union');
        if (!ts.includes("tool: 'test_tool'")) throw new Error('missing union member');
    });

    await check('transport rejects oversized frames', async () => {
        // Simulate a host that sends a huge length prefix
        const { EventEmitter } = require('node:events');
        const { PassThrough } = require('node:stream');
        const stdout = new PassThrough();
        const fakeProc = {
            stdin: new PassThrough(),
            stdout,
            stderr: new PassThrough(),
            on: () => {},
            kill: () => {},
        };
        const transport = new NativeTransport({
            binaryPath: 'fake',
            spawn: () => fakeProc,
        });
        transport.start();

        // Start the request first, then deliver the bad frame after a tick
        // so the pending entry exists when the response arrives.
        const errPromise = transport.request('ping').then(
            () => new Error('expected rejection'),
            (err) => err,
        );
        await new Promise((r) => setImmediate(r));

        const badFrame = Buffer.alloc(4);
        badFrame.writeUInt32LE(2 * 1024 * 1024, 0); // 2MB > 1MB max
        stdout.write(badFrame);

        const err = await Promise.race([
            errPromise,
            new Promise((r) => setTimeout(() => r(new Error('timeout')), 2000)),
        ]);
        transport.close();
        if (!err || !err.message.includes('oversized')) {
            throw new Error(`expected oversized error, got: ${err && err.message}`);
        }
    });

    // --- Live tests (need the built binary) ---

    if (!existsSync(BINARY)) {
        skip('live host tests', `binary not found at ${BINARY} (run cargo build --release)`);
    } else {
        const client = new ZenAgenticClient({ binaryPath: BINARY });
        client.start();

        await check('ping returns pong', async () => {
            const ok = await client.ping();
            if (!ok) throw new Error('ping did not return pong');
        });

        await check('listTools returns 19 tools', async () => {
            const tools = await client.listTools();
            if (tools.length !== 19) throw new Error(`expected 19 tools, got ${tools.length}`);
            const names = tools.map((t) => t.name);
            for (const expected of ['take_snapshot', 'click_by_uid', 'extract_page_content', 'store_document', 'execute_rag_query']) {
                if (!names.includes(expected)) throw new Error(`missing tool: ${expected}`);
            }
        });

        await check('callTool extract_page_content works', async () => {
            const result = await client.callToolJson('extract_page_content', { include_nlp: true, max_length: 100 });
            if (typeof result !== 'object' || result === null) throw new Error('no result object');
        });

        await check('callTool store_document + rag roundtrip', async () => {
            const stored = await client.callToolJson('store_document', { content: 'SDK test document about privacy' });
            if (!stored.document_stored) throw new Error('document not stored');
            const queried = await client.callToolJson('execute_rag_query', { query: 'privacy', top_k: 1 });
            if (!queried.rag_result) throw new Error('no rag_result in query response');
        });

        await check('callTool unknown tool returns error', async () => {
            try {
                await client.callTool('nonexistent_tool', {});
                throw new Error('should have thrown');
            } catch (err) {
                if (!err.message.includes('Unknown tool') && !err.message.includes('failed')) {
                    throw new Error(`unexpected error: ${err.message}`);
                }
            }
        });

        await check('generate-types from live host produces 19 interfaces', async () => {
            const tools = await client.listTools();
            const ts = generateToolTypes(tools);
            const matches = ts.match(/export interface \w+Args/g) || [];
            if (matches.length !== 19) throw new Error(`expected 19 interfaces, got ${matches.length}`);
        });

        await client.close();
    }

    console.log(`\n=== summary ===`);
    console.log(`${passed} passed, ${failed} failed, ${skipped} skipped`);
    if (failed > 0) process.exit(1);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
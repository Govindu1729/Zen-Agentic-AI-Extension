/**
 * CLI smoke tests — run with: node cli/test.js
 * Verifies exit codes and output contracts without needing a live page.
 */
'use strict';

const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');

const ZEN = resolve(__dirname, 'zen.js');
let passed = 0;
let failed = 0;

function run(args, input) {
    const res = spawnSync(process.execPath, [ZEN, ...args], {
        input: input ?? '',
        encoding: 'utf8',
        timeout: 30000,
    });
    return { code: res.status ?? 1, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function check(name, cond) {
    if (cond) {
        passed++;
        console.log(`  [PASS] ${name}`);
    } else {
        failed++;
        console.log(`  [FAIL] ${name}`);
    }
}

console.log('=== zen CLI tests ===\n');

// Usage error
let r = run([]);
check('no args exits 2', r.code === 2);
check('usage mentions commands', r.stderr.includes('usage:'));

r = run(['bogus']);
check('unknown command exits 2', r.code === 2);

r = run(['schema']);
check('schema without name exits 2', r.code === 2);

r = run(['search']);
check('search without query exits 2', r.code === 2);

// Live host commands (require built binary)
r = run(['ping']);
check('ping exits 0 with ok', r.code === 0 && r.stdout.trim() === 'ok');

r = run(['tools']);
check('tools lists 19 tools', r.code === 0 && r.stdout.trim().split('\n').length === 19);
check('tools marks read-only', r.stdout.includes('r ') && r.stdout.includes('w '));

r = run(['schema', 'click_by_uid']);
check('schema returns valid JSON', r.code === 0 && JSON.parse(r.stdout).required.includes('uid'));

r = run(['schema', 'nonexistent_tool']);
check('unknown schema exits 1', r.code === 1);

r = run(['ask', 'test query', '2']);
check('ask returns rag_result', r.code === 0 && JSON.parse(r.stdout).rag_result !== undefined);

r = run(['store', '-'], 'CLI test document about testing');
check('store from stdin works', r.code === 0 && JSON.parse(r.stdout).document_stored === true);

r = run(['store', '/definitely/not/here.md']);
check('store missing file exits 1', r.code === 1);

r = run(['store', '/dev/null']);
check('store empty doc exits 1', r.code === 1);

console.log(`\n=== summary ===\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
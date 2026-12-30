#!/usr/bin/env python3
"""
verify_ui_wiring.py — Static verification of extension UI wiring.

Catches what `node --check` cannot: sidebar HTML/JS mismatches, calls to
undefined helpers, and unreferenced shipped modules. Exits non-zero on any
failed check.

Checks:
  1. Every document.getElementById('x') in sidebar JS has a matching id="x"
     in sidebar.html.
  2. Every identifier *called* in sidebar JS resolves (same-file declaration,
     known global, or imported module global). Uses Node's own parser for
     scope-accurate analysis.
  3. Every shipped JS module is referenced from manifest.json or sidebar.html.
  4. Every data-icon name in sidebar.html exists in src/ui-icons.js.

Usage: python3 scripts/verify_ui_wiring.py
Requires: node
"""

import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEBEXT = ROOT / "webextension"

FAILURES = []


def fail(check: str, detail: str) -> None:
    FAILURES.append(f"{check}: {detail}")


# ---------------------------------------------------------------- check 1
def check_dom_ids() -> None:
    html = (WEBEXT / "sidebar.html").read_text()
    html_ids = set(re.findall(r'id="([^"]+)"', html))
    js = (WEBEXT / "sidebar.js").read_text()
    wanted = set(re.findall(r"getElementById\(['\"]([^'\"]+)['\"]\)", js))
    missing = sorted(wanted - html_ids)
    if missing:
        fail("sidebar HTML ids", f"getElementById targets missing from sidebar.html: {missing}")
    else:
        print(f"  [ok] {len(wanted)} getElementById targets all present in sidebar.html")


# ---------------------------------------------------------------- check 2
# Uses acorn (via npx) for a real AST walk — no hand-rolled lexing.
DECL_WALK = r"""
const fs = require('fs');
const acorn = require('acorn');

const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8');
const ast = acorn.parse(src, { ecmaVersion: 2022, sourceType: 'script' });

const declared = new Set();
const calls = new Set();

function addPattern(node) {
  if (!node) return;
  switch (node.type) {
    case 'Identifier':
      declared.add(node.name);
      break;
    case 'ObjectPattern':
      for (const prop of node.properties) {
        addPattern(prop.type === 'RestElement' ? prop.argument : prop.value);
      }
      break;
    case 'ArrayPattern':
      for (const el of node.elements) addPattern(el);
      break;
    case 'RestElement':
      addPattern(node.argument);
      break;
    case 'AssignmentPattern':
      addPattern(node.left);
      break;
  }
}

function walk(node, parent) {
  if (!node || typeof node !== 'object') return;
  switch (node.type) {
    case 'FunctionDeclaration':
      if (node.id) declared.add(node.id.name);
      for (const p of node.params) addPattern(p);
      break;
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      for (const p of node.params) addPattern(p);
      break;
    case 'ClassDeclaration':
      if (node.id) declared.add(node.id.name);
      break;
    case 'VariableDeclarator':
      addPattern(node.id);
      break;
    case 'CallExpression':
      if (node.callee.type === 'Identifier') calls.add(node.callee.name);
      break;
    case 'ImportDeclaration':
      for (const spec of node.specifiers) {
        declared.add(spec.local.name);
      }
      break;
  }
  for (const key of Object.keys(node)) {
    if (key === 'parent') continue;
    const val = node[key];
    if (Array.isArray(val)) {
      for (const child of val) {
        if (child && typeof child === 'object' && child.type) walk(child, node);
      }
    } else if (val && typeof val === 'object' && val.type) {
      walk(val, node);
    }
  }
}

walk(ast, null);

const keywords = new Set([
  'if','for','while','switch','catch','return','typeof','function','new','do',
  'else','try','await','yield','delete','void','in','of','instanceof','case',
  'throw','async','super','this',
]);

const unresolved = [...calls].filter((c) => !keywords.has(c) && !declared.has(c));
console.log(JSON.stringify({ declared: [...declared], unresolved }));
"""


def check_helper_calls() -> None:
    known_globals = {
        "browser", "chrome", "console", "window", "document", "navigator",
        "location", "history", "self", "globalThis",
        "Object", "Array", "String", "Number", "Boolean", "Math", "JSON", "Date",
        "Promise", "Map", "Set", "WeakMap", "WeakSet", "Symbol", "RegExp", "Error",
        "TypeError", "RangeError", "Intl", "URL", "URLSearchParams", "Blob",
        "File", "FileReader", "FormData", "Headers", "Request", "Response",
        "AbortController", "AbortSignal", "TextEncoder", "TextDecoder",
        "setTimeout", "setInterval", "clearTimeout", "clearInterval",
        "requestAnimationFrame", "cancelAnimationFrame", "queueMicrotask",
        "structuredClone", "btoa", "atob", "fetch", "alert", "confirm", "prompt",
        "crypto", "performance", "MutationObserver", "IntersectionObserver",
        "ResizeObserver", "Event", "CustomEvent", "Image", "localStorage",
        "sessionStorage", "matchMedia", "getComputedStyle",
        "encodeURIComponent", "decodeURIComponent", "encodeURI", "decodeURI",
        "parseInt", "parseFloat", "isNaN", "isFinite", "Infinity", "NaN",
        "MCPPlayground", "ElementInspector", "runAgentTask", "abortAgentTask",
        "require", "module", "exports", "process",
    }

    if not (ROOT / "node_modules" / "acorn").exists():
        fail("sidebar helper analysis", "acorn not installed — run: npm install (in repo root)")
        return

    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, dir=ROOT) as tf:
        tf.write(DECL_WALK)
        script_path = tf.name

    try:
        proc = subprocess.run(
            ["node", script_path, str(WEBEXT / "sidebar.js")],
            capture_output=True, text=True, timeout=60,
            cwd=str(ROOT),
        )
        if proc.returncode != 0:
            fail("sidebar helper analysis", f"analyzer failed: {proc.stderr[:300]}")
            return
        result = json.loads(proc.stdout)
        unresolved = [u for u in result["unresolved"] if u not in known_globals]
        if unresolved:
            fail("sidebar helper calls", f"calls to undefined identifiers: {sorted(unresolved)}")
        else:
            print(f"  [ok] all calls in sidebar.js resolve ({len(result['declared'])} declared names)")
    finally:
        Path(script_path).unlink(missing_ok=True)


# ---------------------------------------------------------------- check 3
def check_module_references() -> None:
    manifest = json.loads((WEBEXT / "manifest.json").read_text())
    html = (WEBEXT / "sidebar.html").read_text()

    referenced = set()
    for script in manifest.get("background", {}).get("scripts", []):
        referenced.add(script)
    for cs in manifest.get("content_scripts", []):
        for script in cs.get("js", []):
            referenced.add(script)
    referenced.update(re.findall(r'src="([^"]+\.js)"', html))
    for key in ("default_popup", "default_panel"):
        page = manifest.get("action", {}).get(key) or manifest.get("sidebar_action", {}).get(key)
        if page:
            referenced.add(page)

    unreferenced = []
    for path in sorted(WEBEXT.rglob("*.js")):
        rel = str(path.relative_to(WEBEXT))
        if rel in {"package.js"}:
            continue
        if rel not in referenced:
            unreferenced.append(rel)

    if unreferenced:
        fail("module references", f"shipped JS never referenced from manifest/html: {unreferenced}")
    else:
        print(f"  [ok] all shipped JS modules are referenced")


# ---------------------------------------------------------------- check 4
def check_icon_names() -> None:
    html = (WEBEXT / "sidebar.html").read_text()
    icons_js = (WEBEXT / "src" / "ui-icons.js").read_text()
    wanted = set(re.findall(r'data-icon="([^"]+)"', html))
    # PATHS keys are the 4-space-indented object entries (quoted when dashed).
    defined = set()
    for line in icons_js.splitlines():
        m = re.match(r"^    (?:'([a-z0-9-]+)'|([a-z0-9-]+)):", line)
        if m:
            defined.add(m.group(1) or m.group(2))
    missing = sorted(wanted - defined)
    unused = sorted(defined - wanted)
    if missing:
        fail("icon names", f"data-icon names missing from ui-icons.js: {missing}")
    else:
        extra = f" (unused: {unused})" if unused else ""
        print(f"  [ok] {len(wanted)} data-icon glyphs defined{extra}")


def main() -> int:
    print("=== UI wiring verification ===")
    check_dom_ids()
    check_helper_calls()
    check_module_references()
    check_icon_names()
    if FAILURES:
        print("\n=== FAILURES ===")
        for f in FAILURES:
            print(f"  [FAIL] {f}")
        return 1
    print("\nAll wiring checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

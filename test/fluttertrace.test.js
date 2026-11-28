'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  parseFlutterTrace,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryMarkdown,
  buildInventoryCsv,
} = require('../src/fluttertrace');
const { FlutterTraceViewModel } = require('../src/view');
const { editorHtml, csp } = require('../src/html');

const SAMPLE_DIR = path.join(__dirname, '..', 'samples');

test('parses Flutter DevTools .flutter-trace.json with jank, shader stall, RSS, secrets and local paths', () => {
  const buf = fs.readFileSync(path.join(SAMPLE_DIR, 'checkout-jank.flutter-trace.json'));
  const parsed = parseFlutterTrace(buf, 'checkout-jank.flutter-trace.json');
  assert.equal(parsed.meta.format, 'Flutter DevTools Performance');
  assert.equal(parsed.meta.frameCount, 4);
  assert.equal(parsed.meta.jankyFrames60, 2);
  assert.equal(parsed.meta.jankyFrames30, 1);
  assert.equal(parsed.meta.shaderJankFrames, 1);
  assert.ok(parsed.findings.some((f) => f.rule === 'SEVERE_FRAME_JANK' && f.severity === 'error'));
  assert.ok(parsed.findings.some((f) => f.rule === 'SHADER_COMPILATION_JANK' && f.severity === 'error'));
  assert.ok(parsed.findings.some((f) => f.rule === 'SECRET_IN_TRACE_ARGS' && f.severity === 'error'));
  assert.ok(parsed.findings.some((f) => f.rule === 'LOCAL_PATH_LEAK' && f.severity === 'warning'));
  assert.ok(parsed.findings.some((f) => f.rule === 'HIGH_MEMORY_RSS' && f.severity === 'warning'));
});

test('parses Dart VM .dart-profile.json CPU profile', () => {
  const buf = fs.readFileSync(path.join(SAMPLE_DIR, 'isolate-cpu.dart-profile.json'));
  const parsed = parseFlutterTrace(buf, 'isolate-cpu.dart-profile.json');
  assert.equal(parsed.meta.format, 'Dart VM CPU Profile');
  assert.ok(parsed.hotspots.some((h) => h.name === 'JsonDecoder.convert'));
  assert.ok(parsed.findings.some((f) => f.rule === 'HOT_DART_FUNCTION'));
  assert.ok(parsed.findings.some((f) => f.rule === 'LOCAL_PATH_LEAK'));
});

test('view model filters by text, kind and findings and returns detail', () => {
  const buf = fs.readFileSync(path.join(SAMPLE_DIR, 'checkout-jank.flutter-trace.json'));
  const parsed = parseFlutterTrace(buf, 'checkout-jank.flutter-trace.json');
  const vm = new FlutterTraceViewModel(parsed, 'checkout-jank.flutter-trace.json', buf.length);
  assert.equal(vm.count(), parsed.rows.length);
  assert.ok(vm.setFilter({ kind: 'findings' }) >= 4);
  assert.ok(vm.setFilter({ text: 'CheckoutListView' }) >= 1);
  const d = vm.detail(parsed.rows[0].index);
  assert.ok(d && d.attrs && d.raw);
});

test('builds audit, diff and CSV/Markdown inventories', () => {
  const a = parseFlutterTrace(fs.readFileSync(path.join(SAMPLE_DIR, 'checkout-jank.flutter-trace.json')), 'checkout-jank.flutter-trace.json');
  const b = parseFlutterTrace(fs.readFileSync(path.join(SAMPLE_DIR, 'isolate-cpu.dart-profile.json')), 'isolate-cpu.dart-profile.json');
  const audit = buildAuditMarkdown([{ fileName: 'checkout-jank.flutter-trace.json', parsed: a }]);
  const diff = buildDiffMarkdown('checkout-jank.flutter-trace.json', a, 'isolate-cpu.dart-profile.json', b);
  const invMd = buildInventoryMarkdown(a, 'checkout-jank.flutter-trace.json');
  const invCsv = buildInventoryCsv(a);
  assert.ok(audit.includes('# Flutter DevTools Trace Audit'));
  assert.ok(diff.includes('# Flutter DevTools Trace Diff'));
  assert.ok(invMd.includes('CheckoutListView.build'));
  assert.ok(invCsv.startsWith('index,line,name,scope,kind,badge,value,risk,security'));
});

test('editorHtml enforces strict CSP with nonce', () => {
  const html = editorHtml({ cspSource: 'vscode-webview://x', script: 's.js', styleUri: 's.css', title: 'checkout-jank.flutter-trace.json', nonce: 'abc123' });
  assert.ok(html.includes(csp('vscode-webview://x', 'abc123')));
  assert.ok(html.includes('nonce="abc123"'));
});

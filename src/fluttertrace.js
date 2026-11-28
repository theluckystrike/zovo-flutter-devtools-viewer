'use strict';
// Offline Flutter DevTools Performance & Dart VM CPU Profile parser/auditor.
// Supports .flutter-trace.json, .dart-profile.json, .devtools.json and .vm-profile.json offline.

const SECRET_RE = /(?:sk_live_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{16,}|gho_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._\-]{16,}|(?:password|passwd|api[_-]?key|secret|token|authorization)\s*[:=]\s*["']?[^\s"',}{]{6,})/i;
const LOCAL_PATH_RE = /(?:\/Users\/[A-Za-z0-9._-]+\/|\/home\/[A-Za-z0-9._-]+\/|C:\\Users\\[A-Za-z0-9._-]+\\)/;

function fmtUs(us) {
  const v = Number(us) || 0;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(2)} s`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(2)} ms`;
  return `${Math.round(v)} us`;
}

function fmtBytes(b) {
  const v = Number(b) || 0;
  if (Math.abs(v) >= 1073741824) return `${(v / 1073741824).toFixed(2)} GB`;
  if (Math.abs(v) >= 1048576) return `${(v / 1048576).toFixed(2)} MB`;
  if (Math.abs(v) >= 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${Math.round(v)} B`;
}

function safeJson(obj) {
  try {
    return JSON.stringify(obj, null, 2);
  } catch (e) {
    return String(obj);
  }
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseFlutterTrace(buf, fileName = 'capture.flutter-trace.json') {
  const text = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '');
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Flutter DevTools trace file is empty.');
  const totalLines = text ? text.split(/\r?\n/).length : 0;

  let root;
  try {
    root = JSON.parse(trimmed);
  } catch (e) {
    throw new Error(`Invalid Flutter DevTools JSON: ${e.message}`);
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) {
    throw new Error('Expected a Flutter DevTools or Dart VM CPU profile JSON object.');
  }

  const perf = root.performance && typeof root.performance === 'object' ? root.performance : root;
  const frames = Array.isArray(perf.flutterFrames) ? perf.flutterFrames : (Array.isArray(root.flutterFrames) ? root.flutterFrames : []);
  const traceEvents = Array.isArray(perf.traceEvents) ? perf.traceEvents : (Array.isArray(root.traceEvents) ? root.traceEvents : []);
  const cpuBlock = root.cpuProfile || (root.cpuProfiler && root.cpuProfiler.cpuProfile) || (root.functions && root.samples ? root : null);
  const memory = root.memory && typeof root.memory === 'object' ? root.memory : null;

  if (!frames.length && !traceEvents.length && !cpuBlock && !memory) {
    throw new Error('No flutterFrames, traceEvents, cpuProfile or memory sections found in this file.');
  }

  const dialect = frames.length
    ? 'Flutter DevTools Performance'
    : (cpuBlock ? 'Dart VM CPU Profile' : 'Flutter DevTools Capture');

  const rows = [];
  const hotspots = [];
  const runtime = [];
  const findings = [];
  let rowIndex = 0;

  function addFinding(row, severity, rule, message) {
    const f = { severity, rule, scope: row.scope, message, line: row.line };
    findings.push(f);
    row.findings.push(f);
    if (severity === 'error') {
      row.errorCount += 1;
      row.risk = 'error';
    } else {
      row.warningCount += 1;
      if (row.risk !== 'error') row.risk = 'warning';
    }
  }

  // 1. Parse Flutter Frames
  let jankyFrames60 = 0;
  let jankyFrames30 = 0;
  let shaderJankFrames = 0;
  let maxFrameUs = 0;

  for (let i = 0; i < frames.length; i += 1) {
    const fr = frames[i];
    if (!fr || typeof fr !== 'object') continue;
    rowIndex += 1;
    const num = fr.number != null ? fr.number : i + 1;
    const uiUs = Number(fr.elapsed ?? fr.uiDuration ?? fr.build ?? 0) || 0;
    const rasterUs = Number(fr.raster ?? fr.rasterDuration ?? fr.gpu ?? 0) || 0;
    const shaderUs = Number(fr.shaderCompilation ?? fr.shaderDuration ?? 0) || 0;
    const totalUs = Math.max(uiUs + rasterUs, Number(fr.totalDuration) || 0);
    if (totalUs > maxFrameUs) maxFrameUs = totalUs;

    const row = {
      index: rowIndex,
      line: Number(num) || rowIndex,
      name: `Frame #${num}`,
      scope: 'flutter-frame',
      kind: 'hotspot',
      badge: shaderUs > 0 ? 'SHADER' : 'FRAME',
      value: `UI ${fmtUs(uiUs)} / Raster ${fmtUs(rasterUs)}`,
      security: 'clean',
      risk: 'ok',
      errorCount: 0,
      warningCount: 0,
      raw: safeJson(fr),
      findings: [],
      attrs: {
        frameNumber: num,
        uiDuration: fmtUs(uiUs),
        rasterDuration: fmtUs(rasterUs),
        totalDuration: fmtUs(totalUs),
        shaderCompilation: fmtUs(shaderUs),
        vsyncOverhead: fmtUs(Number(fr.vsyncOverhead) || 0),
      },
    };

    if (uiUs > 33333 || rasterUs > 33333) {
      jankyFrames30 += 1;
      jankyFrames60 += 1;
      addFinding(row, 'error', 'SEVERE_FRAME_JANK', `Frame #${num} exceeded 33.3ms 30fps budget (UI ${fmtUs(uiUs)}, Raster ${fmtUs(rasterUs)}).`);
      row.security = 'jank-30fps';
    } else if (uiUs > 16667 || rasterUs > 16667) {
      jankyFrames60 += 1;
      addFinding(row, 'warning', 'FRAME_JANK_60FPS', `Frame #${num} exceeded 16.67ms 60fps budget (UI ${fmtUs(uiUs)}, Raster ${fmtUs(rasterUs)}).`);
      row.security = 'jank-60fps';
    }
    if (shaderUs >= 4000) {
      shaderJankFrames += 1;
      addFinding(row, 'error', 'SHADER_COMPILATION_JANK', `Frame #${num} spent ${fmtUs(shaderUs)} in shader compilation.`);
      row.security = 'shader-jank';
    }

    rows.push(row);
    hotspots.push({
      index: row.index,
      name: row.name,
      scope: 'flutter-frame',
      durationUs: totalUs,
      value: row.value,
      risk: row.risk,
    });
  }

  // 2. Parse Dart VM CPU Profile (functions + samples)
  let totalCpuSamples = 0;
  if (cpuBlock && typeof cpuBlock === 'object') {
    const funcs = Array.isArray(cpuBlock.functions) ? cpuBlock.functions : [];
    const samples = Array.isArray(cpuBlock.samples) ? cpuBlock.samples : [];
    totalCpuSamples = samples.length || Number(cpuBlock.sampleCount) || 0;
    const hitCount = new Map();
    for (const s of samples) {
      if (!s || typeof s !== 'object') continue;
      const stack = Array.isArray(s.stack) ? s.stack : [];
      if (stack.length) {
        const top = Number(stack[0]);
        hitCount.set(top, (hitCount.get(top) || 0) + 1);
      }
    }
    const fnList = funcs.map((fn, idx) => {
      const fObj = fn && fn.function ? fn.function : fn || {};
      const name = String(fObj.name || fObj.resolvedUrl || `fn_${idx}`);
      const uri = String(fObj.location && fObj.location.script ? fObj.location.script.uri : (fObj.resolvedUrl || 'dart:core'));
      const exclusive = Number(fn && fn.exclusiveTicks) || hitCount.get(idx) || 0;
      const inclusive = Number(fn && fn.inclusiveTicks) || exclusive;
      return { idx, name, uri, exclusive, inclusive };
    }).sort((a, b) => b.exclusive - a.exclusive || b.inclusive - a.inclusive);

    const denom = Math.max(1, totalCpuSamples || fnList.reduce((acc, x) => acc + x.exclusive, 0));
    for (const fn of fnList.slice(0, 200)) {
      rowIndex += 1;
      const pct = ((fn.exclusive / denom) * 100).toFixed(1);
      const row = {
        index: rowIndex,
        line: fn.idx + 1,
        name: fn.name,
        scope: fn.uri,
        kind: 'hotspot',
        badge: 'DART-CPU',
        value: `${fn.exclusive} self ticks (${pct}%)`,
        security: 'clean',
        risk: 'ok',
        errorCount: 0,
        warningCount: 0,
        raw: safeJson(fn),
        findings: [],
        attrs: {
          functionName: fn.name,
          scriptUri: fn.uri,
          exclusiveTicks: fn.exclusive,
          inclusiveTicks: fn.inclusive,
          sharePct: `${pct}%`,
        },
      };
      if (Number(pct) >= 25) {
        addFinding(row, 'warning', 'HOT_DART_FUNCTION', `Dart function "${fn.name}" accounts for ${pct}% of sampled CPU ticks.`);
        row.security = 'cpu-hotspot';
      }
      if (LOCAL_PATH_RE.test(fn.uri)) {
        addFinding(row, 'warning', 'LOCAL_PATH_LEAK', `Dart script URI exposes a local workstation path: ${fn.uri}`);
        if (row.security === 'clean') row.security = 'local-path';
      }
      if (SECRET_RE.test(`${fn.name} ${fn.uri}`)) {
        addFinding(row, 'error', 'SECRET_IN_TRACE_ARGS', `Function metadata contains a credential or token pattern.`);
        row.security = 'secret-leak';
      }
      rows.push(row);
      hotspots.push({
        index: row.index,
        name: fn.name,
        scope: fn.uri,
        durationUs: fn.exclusive * 1000,
        value: row.value,
        risk: row.risk,
      });
    }
  }

  // 3. Parse timeline traceEvents
  for (let i = 0; i < traceEvents.length; i += 1) {
    const ev = traceEvents[i];
    if (!ev || typeof ev !== 'object') continue;
    const dur = Number(ev.dur) || 0;
    const rawArgs = ev.args ? safeJson(ev.args) : '';
    const hasSecret = rawArgs && SECRET_RE.test(rawArgs);
    const hasPath = rawArgs && LOCAL_PATH_RE.test(rawArgs);
    const isSlow = dur >= 16667;
    if (!isSlow && !hasSecret && !hasPath && i >= 120) continue;

    rowIndex += 1;
    const row = {
      index: rowIndex,
      line: i + 1,
      name: String(ev.name || '(event)'),
      scope: String(ev.cat || 'flutter-timeline'),
      kind: dur > 0 ? 'hotspot' : 'runtime',
      badge: String(ev.ph || 'X').toUpperCase(),
      value: dur > 0 ? fmtUs(dur) : String(ev.cat || 'meta'),
      security: 'clean',
      risk: 'ok',
      errorCount: 0,
      warningCount: 0,
      raw: safeJson(ev),
      findings: [],
      attrs: {
        name: ev.name || '(event)',
        category: ev.cat || '',
        phase: ev.ph || '',
        duration: fmtUs(dur),
        pid: ev.pid ?? 0,
        tid: ev.tid ?? 0,
      },
    };
    if (dur >= 50000) {
      addFinding(row, 'error', 'SLOW_TIMELINE_SPAN', `Timeline span "${row.name}" took ${fmtUs(dur)} (>= 50 ms).`);
      row.security = 'slow-span';
    } else if (dur >= 16667) {
      addFinding(row, 'warning', 'SLOW_TIMELINE_SPAN', `Timeline span "${row.name}" took ${fmtUs(dur)} (>= 16.67 ms).`);
      row.security = 'slow-span';
    }
    if (hasSecret) {
      addFinding(row, 'error', 'SECRET_IN_TRACE_ARGS', `Timeline event "${row.name}" args match a secret, API key or bearer token.`);
      row.security = 'secret-leak';
    }
    if (hasPath) {
      addFinding(row, 'warning', 'LOCAL_PATH_LEAK', `Timeline event "${row.name}" args expose a local workstation path.`);
      if (row.security === 'clean') row.security = 'local-path';
    }
    rows.push(row);
    if (row.kind === 'hotspot') {
      hotspots.push({ index: row.index, name: row.name, scope: row.scope, durationUs: dur, value: row.value, risk: row.risk });
    } else {
      runtime.push({ index: row.index, name: row.name, scope: row.scope, value: row.value, badge: row.badge });
    }
  }

  // 4. Parse Memory & DevTools Metadata
  const metaKeys = ['dartDevToolsScreen', 'devtoolsVersion', 'flutterVersion', 'activeScreenId'];
  for (const k of metaKeys) {
    if (root[k] != null) {
      rowIndex += 1;
      const row = {
        index: rowIndex,
        line: rowIndex,
        name: k,
        scope: 'devtools-meta',
        kind: 'runtime',
        badge: 'META',
        value: String(root[k]),
        security: 'clean',
        risk: 'ok',
        errorCount: 0,
        warningCount: 0,
        raw: safeJson({ [k]: root[k] }),
        findings: [],
        attrs: { key: k, value: String(root[k]) },
      };
      rows.push(row);
      runtime.push({ index: row.index, name: row.name, scope: row.scope, value: row.value, badge: 'META' });
    }
  }

  let peakRssBytes = 0;
  if (memory) {
    const samples = Array.isArray(memory.samples) ? memory.samples : [memory];
    for (let i = 0; i < samples.length; i += 1) {
      const m = samples[i];
      if (!m || typeof m !== 'object') continue;
      const rss = Number(m.rss || m.rssBytes || 0) || 0;
      const heapUsed = Number(m.used || m.heapUsed || m.capacity || 0) || 0;
      if (rss > peakRssBytes) peakRssBytes = rss;
      rowIndex += 1;
      const row = {
        index: rowIndex,
        line: i + 1,
        name: `memory_sample_${i + 1}`,
        scope: 'dart-vm-memory',
        kind: 'runtime',
        badge: 'MEM',
        value: `RSS ${fmtBytes(rss)} · Heap ${fmtBytes(heapUsed)}`,
        security: 'clean',
        risk: 'ok',
        errorCount: 0,
        warningCount: 0,
        raw: safeJson(m),
        findings: [],
        attrs: { rss: fmtBytes(rss), heapUsed: fmtBytes(heapUsed), external: fmtBytes(Number(m.external) || 0) },
      };
      if (rss >= 512 * 1048576) {
        addFinding(row, 'warning', 'HIGH_MEMORY_RSS', `Dart VM RSS reached ${fmtBytes(rss)} (>= 512 MB).`);
        row.security = 'memory-pressure';
      }
      rows.push(row);
      runtime.push({ index: row.index, name: row.name, scope: row.scope, value: row.value, badge: 'MEM' });
    }
  }

  const findingErrors = findings.filter((f) => f.severity === 'error').length;
  const findingWarnings = findings.filter((f) => f.severity === 'warning').length;

  return {
    totalLines,
    meta: {
      format: dialect,
      frameCount: frames.length,
      jankyFrames60,
      jankyFrames30,
      shaderJankFrames,
      maxFrameUs,
      cpuSamples: totalCpuSamples,
      peakRssBytes,
      duration: frames.length
        ? `${frames.length} frames (${jankyFrames60} janky)`
        : `${totalCpuSamples} CPU samples`,
    },
    stats: {
      rowCount: rows.length,
      hotspotCount: hotspots.length,
      runtimeCount: runtime.length,
      findingErrors,
      findingWarnings,
    },
    rows,
    hotspots,
    runtime,
    findings,
  };
}

function buildAuditMarkdown(entries) {
  const lines = ['# Flutter DevTools Trace Audit', ''];
  for (const { fileName, parsed } of entries) {
    lines.push(`## ${fileName}`);
    lines.push('');
    lines.push(`- **Format:** ${parsed.meta.format}`);
    lines.push(`- **Frames:** ${parsed.meta.frameCount} (${parsed.meta.jankyFrames60} >16.67ms, ${parsed.meta.jankyFrames30} >33.3ms, ${parsed.meta.shaderJankFrames} shader stalls)`);
    lines.push(`- **Dart CPU Samples:** ${parsed.meta.cpuSamples}`);
    lines.push(`- **Peak RSS:** ${fmtBytes(parsed.meta.peakRssBytes)}`);
    lines.push(`- **Findings:** ${parsed.stats.findingErrors} errors, ${parsed.stats.findingWarnings} warnings`);
    lines.push('');
    if (parsed.hotspots.length) {
      lines.push('### Top Frames & Hotspots');
      lines.push('');
      lines.push('| Name | Scope | Measurement | Risk |');
      lines.push('| --- | --- | --- | --- |');
      for (const h of parsed.hotspots.slice(0, 15)) {
        lines.push(`| ${h.name} | ${h.scope} | ${h.value} | ${h.risk} |`);
      }
      lines.push('');
    }
    if (parsed.findings.length) {
      lines.push('### Findings');
      lines.push('');
      for (const f of parsed.findings) {
        lines.push(`- **[${f.severity.toUpperCase()}] ${f.rule}** (${f.scope}): ${f.message}`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

function buildDiffMarkdown(leftName, left, rightName, right) {
  const deltaJank = right.meta.jankyFrames60 - left.meta.jankyFrames60;
  const deltaMax = right.meta.maxFrameUs - left.meta.maxFrameUs;
  const lines = [
    '# Flutter DevTools Trace Diff',
    '',
    `- **Baseline:** ${leftName} (${left.meta.frameCount} frames, ${left.meta.jankyFrames60} janky, max ${fmtUs(left.meta.maxFrameUs)}, ${left.stats.findingErrors} errors)`,
    `- **Comparison:** ${rightName} (${right.meta.frameCount} frames, ${right.meta.jankyFrames60} janky, max ${fmtUs(right.meta.maxFrameUs)}, ${right.stats.findingErrors} errors)`,
    `- **Janky Frame Delta:** ${deltaJank >= 0 ? '+' : ''}${deltaJank}`,
    `- **Max Frame Delta:** ${deltaMax >= 0 ? '+' : ''}${fmtUs(deltaMax)}`,
    '',
    '## Summary Comparison',
    '',
    '| Metric | Baseline | Comparison |',
    '| --- | --- | --- |',
    `| Format | ${left.meta.format} | ${right.meta.format} |`,
    `| Total Frames | ${left.meta.frameCount} | ${right.meta.frameCount} |`,
    `| Janky (>16.67ms) | ${left.meta.jankyFrames60} | ${right.meta.jankyFrames60} |`,
    `| Shader Stalls | ${left.meta.shaderJankFrames} | ${right.meta.shaderJankFrames} |`,
    `| CPU Samples | ${left.meta.cpuSamples} | ${right.meta.cpuSamples} |`,
    `| Peak RSS | ${fmtBytes(left.meta.peakRssBytes)} | ${fmtBytes(right.meta.peakRssBytes)} |`,
    `| Errors | ${left.stats.findingErrors} | ${right.stats.findingErrors} |`,
    '',
  ];
  return lines.join('\n');
}

function buildInventoryMarkdown(parsed, fileName) {
  const lines = [
    `# Flutter DevTools Trace Inventory: ${fileName}`,
    '',
    `- **Format:** ${parsed.meta.format}`,
    `- **Summary:** ${parsed.meta.duration}`,
    `- **Rows:** ${parsed.rows.length}`,
    '',
    '| # | Name | Scope | Badge | Value | Risk |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of parsed.rows) {
    lines.push(`| ${r.index} | ${r.name} | ${r.scope} | ${r.badge} | ${r.value} | ${r.risk} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function buildInventoryCsv(parsed) {
  const header = 'index,line,name,scope,kind,badge,value,risk,security';
  const body = parsed.rows.map((r) => [
    r.index,
    r.line,
    csvCell(r.name),
    csvCell(r.scope),
    csvCell(r.kind),
    csvCell(r.badge),
    csvCell(r.value),
    csvCell(r.risk),
    csvCell(r.security),
  ].join(','));
  return [header, ...body].join('\n') + '\n';
}

module.exports = {
  parseFlutterTrace,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryMarkdown,
  buildInventoryCsv,
  fmtUs,
  fmtBytes,
};

#!/usr/bin/env node
// Audit catch handlers in the UI packages for silent error swallows.
//
// Scope: platform/react/src and platform/rn-components/src only — the two
// UI packages of slice F; other platform packages are out of scope.
//
// Slice F of #1916 (#1996): every `catch` block and inline `.catch(...)`
// in platform/react/src and platform/rn-components/src (non-test) must
// either surface the error, apply a deliberate fallback, or carry a
// comment stating *why* swallowing is safe. This script classifies each
// site so the audit is repeatable and cheap to re-run.
//
// Usage (run before push; it is a manual reporting tool, not a CI gate):
//   node scripts/audit-ui-silent-catches.mjs           # summary + suspicious sites
//   node scripts/audit-ui-silent-catches.mjs --table   # full per-site table
//   node scripts/audit-ui-silent-catches.mjs --json    # machine-readable output
//
// Dispositions:
//   surface    — body reports the error (toast, state, log, rethrow, …)
//   fallback   — body applies a deliberate recovery value
//   documented — body carries a comment (the "why swallow" idiom)
//   fire-and-forget — inline .catch handler, promise idiom
//   silent-*   — nothing of the above; needs a why-comment or a surface
//
// Exit code is always 0 (reporting tool, not a CI gate).

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PACKAGES = ['platform/react/src', 'platform/rn-components/src'];
const asJson = process.argv.includes('--json');
const asTable = process.argv.includes('--table');

const isTestFile = (f) => /\.test\.[mc]?[jt]sx?$|\.spec\.[mc]?[jt]sx?$/.test(f);

const walk = (dir) => {
  let out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(walk(p));
    else if (/\.[mc]?[jt]sx?$/.test(entry.name) && !isTestFile(p)) out.push(p);
  }
  return out;
};

// Blank out comments and string literals WITHOUT shifting offsets or line
// numbers (same-length \u0000 padding, newlines kept) so brace matching on
// the scrubbed text still lines up with the original source.
const scrub = (src) =>
  src.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`/g,
    (m) => m.replace(/[^\n]/g, '\u0000'),
  );

// First balanced-brace block starting at/after `from` in `src`.
const nextBraceBlock = (src, from) => {
  const open = src.indexOf('{', from);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return [open, i];
    }
  }
  return null;
};

const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;

const SURFACE =
  /console\.(log|warn|error|info)\b|\blog\.(error|warn|info|log)\b|\blog\('(warn|error|info|log)'|\bthrow\b|Toast\.show|\btoast\b|\bnotify\w*\b|apiErrorMessage|onError\b|onActionError\b|onLiftError\b|onFlushFailure\b|setError\w*\(|setUninstallError\(|setLeaveError\(|setMicError\(|setSqlResult\(|setMessage\(|setLocalState\(|setStatus\(|\bfail\(|\berror\(|Error\(|\btrack\w*\(|\bendSession\(/;

const FALLBACK =
  /\breturn\b|\bvalue\s*=\s*[^=]|=\s*defaults|\bforward\(|\bstopStream\(|\.add\(|\bclear\(|\bresett?e\(|\bdispose\(|\bnavigate\s*=\s*undefined\b|Ref\.current\s*=\s*false\b|\bembedOrigin\s*=\s*undefined\b/;

const classify = (body, kind) => {
  const code = body.trim();
  const hasComment = /\/\*[\s\S]*?\*\/|\/\/[^\n]*$/.test(code);
  if (hasComment) return 'documented';
  if (SURFACE.test(code)) return 'surface';
  if (FALLBACK.test(code)) return 'fallback';
  // Inline promise handlers: `() => undefined` / `() => { … }` fire-and-forget
  // idiom (already reads as deliberate; the repo also uses `void p.catch(…)`).
  if (kind === 'inline') return 'fire-and-forget';
  if (code === '') return 'silent-empty';
  return 'silent-undocumented';
};

const sites = [];
for (const pkg of PACKAGES) {
  const dir = path.join(ROOT, pkg);
  if (!fs.existsSync(dir)) continue;
  for (const file of walk(dir)) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    const clean = scrub(src);
    for (const m of clean.matchAll(/\bcatch\s*(\(([^)]*)\))?\s*\{/g)) {
      const block = nextBraceBlock(clean, m.index + m[0].length - 1);
      if (!block) continue;
      sites.push({
        file: rel,
        line: lineOf(src, m.index),
        kind: 'block',
        param: (m[2] || '').trim(),
        body: src.slice(block[0] + 1, block[1]),
      });
    }
    for (const m of clean.matchAll(/\.catch\(\s*/g)) {
      const start = m.index + m[0].length;
      // args are simple arrows or identifiers; take up to first top-level ')'
      let depth = 1,
        end = start;
      for (; end < clean.length && depth; end++) {
        if (clean[end] === '(') depth++;
        else if (clean[end] === ')') depth--;
      }
      const arg = src.slice(start, end - 1).trim();
      sites.push({
        file: rel,
        line: lineOf(src, m.index),
        kind: 'inline',
        param: '',
        body: arg,
      });
    }
  }
}
for (const s of sites) s.disposition = classify(s.body, s.kind);

const order = [
  'surface',
  'fallback',
  'documented',
  'fire-and-forget',
  'silent-undocumented',
  'silent-empty',
];
const summary = {};
for (const d of order)
  summary[d] = sites.filter((s) => s.disposition === d).length;
summary.total = sites.length;

if (asJson) {
  console.log(JSON.stringify({ summary, sites }, null, 2));
} else {
  console.log(
    `silent-catch audit — ${sites.length} catch sites (${PACKAGES.join(', ')})`,
  );
  for (const [k, v] of Object.entries(summary))
    console.log(`  ${k.padEnd(20)} ${v}`);
  const suspicious = sites.filter((s) => s.disposition.startsWith('silent'));
  if (suspicious.length) {
    console.log('\nSILENT (no surface, no fallback, no why-comment):');
    for (const s of suspicious)
      console.log(
        `  ${s.file}:${s.line}  [${s.kind}${s.param ? ' (' + s.param + ')' : ''}]  ${s.body.trim().replace(/\s+/g, ' ').slice(0, 90)}`,
      );
  } else {
    console.log('\nNo silent swallows found.');
  }
  if (asTable) {
    console.log('\nFull table:');
    for (const s of sites)
      console.log(`  ${s.disposition.padEnd(18)} ${s.file}:${s.line}`);
  }
}

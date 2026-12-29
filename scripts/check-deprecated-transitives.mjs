#!/usr/bin/env node

/**
 * Deprecated-transitive tracking gate (#2558).
 *
 * The pnpm tree carries transitive dependency versions that npm marks
 * deprecated. None of them ship in runtime bundles and none carry open
 * advisories (the advisory work is tracked separately in #2521, #2529,
 * #2533, #2554 and #2556), so the remediation is upstream upgrades of
 * their parent packages, not local overrides: every entry below clears
 * when its parent moves (see the plan comment for the per-entry
 * replacement). This script pins the inventory so the list cannot grow
 * or shrink silently:
 *
 * 1. every deprecated transitive resolved in pnpm-lock.yaml is a
 *    known entry (name, version, and the npm deprecation message),
 * 2. the count matches the known set — a new deprecated resolution
 *    (a fresh pin dragging an unknown deprecated version into the
 *    lockfile) fails the gate until the inventory is extended,
 * 3. a version change on a known entry fails too, so the entry is
 *    re-verified against npm at bump time.
 *
 * When an upstream upgrade clears an entry (e.g. #2521's bullmq bump
 * removing node-abort-controller), delete it here in the same change
 * and record the replacement so the next gate failure is a warning,
 * not an archaeology exercise.
 *
 * Inventory basis: main at 64c3e7510 (2026-12-29). chalk@4 and
 * whatwg-encoding cleared from the tree since the issue's audit
 * (5b37285fd-era main); @mdxeditor/editor@4.5.0 surfaced (deprecated
 * 2026-12-20: "Security fixes: upgrade to 5.0.5, or at least 4.6.8";
 * remediation tracked with the react editor dependency, not here).
 *
 * Usage: node scripts/check-deprecated-transitives.mjs
 * Exits 1 on any unknown, unexpected-version, or message-mismatched
 * deprecated resolution.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Each entry: name, exact resolved version, and the npm deprecation
// message the lockfile records. A resolution that matches on name+version
// but carries a different message means npm re-worded or re-targeted the
// deprecation — re-verify against npm and update the entry.
const KNOWN = [
  {
    name: '@esbuild-kit/core-utils',
    version: '3.3.2',
    message: 'Merged into tsx: https://tsx.hirok.io',
    replacement: 'merged into tsx (via drizzle-kit)',
  },
  {
    name: '@esbuild-kit/esm-loader',
    version: '2.6.5',
    message: 'Merged into tsx: https://tsx.hirok.io',
    replacement: 'merged into tsx (via drizzle-kit)',
  },
  {
    name: '@mdxeditor/editor',
    version: '4.5.0',
    message: 'Security fixes: upgrade to 5.0.5, or at least 4.6.8',
    replacement: 'react editor dependency upgrade (≥4.6.8)',
  },
  {
    name: '@opentelemetry/sdk-trace-base',
    version: '2.12.0',
    message: 'Use @opentelemetry/sdk-trace package',
    replacement: 'fedify/@opentelemetry chain upgrade',
  },
  {
    name: '@sentry/cli',
    version: '3.3.5',
    message: 'Use the sentry package instead.',
    replacement: '@sentry/node upgrade',
  },
  {
    name: '@sentry/cli',
    version: '3.4.0',
    message: 'Use the sentry package instead.',
    replacement: '@sentry/node upgrade',
  },
  {
    name: '@types/parse-path',
    version: '7.1.0',
    message:
      'This is a stub types definition. parse-path provides its own type definitions',
    replacement: 'parse-path stub types (dev tooling)',
  },
  {
    name: 'git-raw-commits',
    version: '2.0.11',
    message:
      'Deprecated and no longer maintained. Use @conventional-changelog/git-client instead',
    replacement: 'commitlint 18+ → @conventional-changelog/git-client',
  },
  {
    name: 'sourcemap-codec',
    version: '1.4.8',
    message: 'Please use @jridgewell/sourcemap-codec instead',
    replacement: 'magic-string 0.25.9 leg',
  },
  {
    name: 'glob',
    version: '7.2.3',
    message: null,
    replacement: 'current glob releases (parent upgrade)',
  },
  {
    name: 'glob',
    version: '8.1.0',
    message: null,
    replacement: 'current glob releases (parent upgrade)',
  },
  {
    name: 'inflight',
    version: '1.0.6',
    message: null,
    replacement: 'lru-cache (via glob 7/8)',
  },
  {
    name: 'node-abort-controller',
    version: '3.1.1',
    message: 'This package is no longer needed on supported Node.js versions',
    replacement: 'bullmq 6 bump (#2521)',
  },
  {
    name: 'node-domexception',
    version: '1.0.0',
    message: "Use your platform's native DOMException instead",
    replacement: 'fetch-blob/node-fetch chain upgrade',
  },
  {
    name: 'rimraf',
    version: '3.0.2',
    message: 'Rimraf versions prior to v4 are no longer supported',
    replacement: 'del → rimraf v4+ in dev scripts',
  },
];

const lockPath = join(ROOT, 'pnpm-lock.yaml');
const lock = readFileSync(lockPath, 'utf-8');

// Walk the lockfile line-wise: each 2-space-indented `name@version:` key
// starts a packages-section entry, and a 6-space-indented `deprecated:`
// inside it marks that resolution as npm-deprecated. Walk-back-to-key is
// required because the deprecation message sits a few lines below the key
// (after `resolution:`/`engines:`).
const lines = lock.split('\n');
const found = new Map(); // name -> Map(version -> message)
let current = null;
for (const line of lines) {
  const keyMatch = line.match(/^ {2}(.+):\s*$/);
  if (keyMatch) {
    const key = keyMatch[1].replace(/^'|'$/g, '');
    const at = key.lastIndexOf('@');
    // Scoped names keep their first @; the version separator is the
    // last @ in the key (none of the deprecated names carry an @ in the
    // name part, so lastIndexOf is safe here).
    current =
      at > 0 ? { name: key.slice(0, at), version: key.slice(at + 1) } : null;
    continue;
  }
  const depMatch = line.match(/^ {4,6}deprecated:\s*(.*)$/);
  if (depMatch && current) {
    if (!found.has(current.name)) found.set(current.name, new Map());
    found.get(current.name).set(current.version, depMatch[1].trim());
  }
}

let failed = false;

const fail = (msg) => {
  failed = true;
  console.error(`Check failed: ${msg}`);
};

// 1. Every lockfile deprecated resolution must be known.
for (const [name, versions] of found) {
  for (const [version, message] of versions) {
    const entry = KNOWN.find((k) => k.name === name && k.version === version);
    if (!entry) {
      fail(
        `unknown deprecated transitive ${name}@${version} in pnpm-lock.yaml ` +
          `(message: ${message || '(none)'}) — not in the #2558 inventory; ` +
          `identify its parent, record the upstream replacement, then add ` +
          `the entry to KNOWN in scripts/check-deprecated-transitives.mjs.`,
      );
      continue;
    }
    // 2. The recorded deprecation message must still match npm's.
    const msg = message.replace(/^'|'$/g, '');
    if (
      entry.message &&
      msg &&
      !msg.startsWith(entry.message.split('...')[0])
    ) {
      fail(
        `${name}@${version} deprecation message changed — npm re-worded or ` +
          `re-targeted it. Lockfile says: "${msg}". Inventory expects: ` +
          `"${entry.message}". Re-verify against npm and update the entry.`,
      );
    }
  }
}

// 3. Every known entry must still be present (a silent upgrade that
// clears one is good news — remove the entry in the same change).
for (const entry of KNOWN) {
  const versions = found.get(entry.name);
  if (!versions || !versions.has(entry.version)) {
    fail(
      `known deprecated transitive ${entry.name}@${entry.version} is no ` +
        `longer resolved in pnpm-lock.yaml — the tree cleared it. Remove ` +
        `the entry from scripts/check-deprecated-transitives.mjs in the ` +
        `same change (replacement: ${entry.replacement}).`,
    );
  }
}

const total = [...found.values()].reduce((n, m) => n + m.size, 0);
if (!failed) {
  console.log(
    `Check OK: ${total} deprecated transitive resolution(s) in ` +
      `pnpm-lock.yaml, all in the #2558 inventory (out of ${KNOWN.length} ` +
      `known entries).`,
  );
}
process.exit(failed ? 1 : 0);

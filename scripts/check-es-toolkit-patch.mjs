#!/usr/bin/env node

/**
 * es-toolkit advisory gate (GHSA-mc5p-3gj7-h877 — #2529).
 *
 * @fedify/* and mermaid pull in es-toolkit versions below 1.53.1, where
 * `template` in es-toolkit/compat allows code injection. The
 * pnpm-workspace.yaml override is the remediation. CI has no pnpm audit gate,
 * so this pins it against regression:
 * 1. no es-toolkit below 1.53.1 is resolved anywhere in pnpm-lock.yaml
 * 2. the exact-version "es-toolkit" override is still present and patched
 *
 * Usage: node scripts/check-es-toolkit-patch.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIN_PATCHED = '1.53.1';

const read = (file) => readFileSync(join(ROOT, file), 'utf-8');

const belowFixed = (version) =>
  version.localeCompare(MIN_PATCHED, 'en', { numeric: true }) < 0;

const fail = (message) => {
  console.error(`Check failed: ${message} (GHSA-mc5p-3gj7-h877).`);
  process.exit(1);
};

// Dependency edges are scanned as well as declaration keys: only the edges
// show what a hand-merged lockfile would actually install.
const lock = read('pnpm-lock.yaml');
const versions = [
  ...new Set(
    [
      ...lock.matchAll(/\bes-toolkit@(\d+\.\d+\.\d+)/g),
      ...lock.matchAll(/^\s+es-toolkit:\s*(\d+\.\d+\.\d+)\s*$/gm),
    ].map((m) => m[1]),
  ),
];
const stale = versions.filter(belowFixed);
if (stale.length) {
  fail(
    `pnpm-lock.yaml resolves es-toolkit ${stale.join(', ')}, fixed in >=${MIN_PATCHED}`,
  );
}

// Range-keyed or caret overrides are rejected on purpose, so a changed
// override has to be reviewed together with this gate.
const override = read('pnpm-workspace.yaml').match(
  /^\s*"?es-toolkit"?:\s*"?(\d+\.\d+\.\d+)"?\s*$/m,
)?.[1];
if (!override) {
  fail('exact "es-toolkit" override missing from pnpm-workspace.yaml');
}
if (belowFixed(override)) {
  fail(`es-toolkit override ${override} is below >=${MIN_PATCHED}`);
}

console.log(
  `Check OK: es-toolkit resolves to ${versions.join(', ') || '(nothing)'}, ` +
    `override ${override} (>=${MIN_PATCHED}).`,
);

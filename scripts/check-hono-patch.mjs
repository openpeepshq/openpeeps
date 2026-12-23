#!/usr/bin/env node

/**
 * hono advisory gate (GHSA-fchq-xxfc-3c5m, #2531).
 *
 * hono reaches the tree through @modelcontextprotocol/node and
 * @hono/node-server and is held at one version by the `hono@<5` override in
 * pnpm-workspace.yaml. That override once pinned a vulnerable release, which
 * made bumping the consumers a no-op. CI has no pnpm audit gate, so this pins
 * the remediation:
 * 1. no hono below 4.13.26 is resolved anywhere in pnpm-lock.yaml
 * 2. the `hono@<5` override is present at a patched version
 *
 * Usage: node scripts/check-hono-patch.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIN_PATCHED = '4.13.26';

const belowFixed = (version) => {
  const [a, b, c] = version.split('.').map(Number);
  const [ma, mb, mc] = MIN_PATCHED.split('.').map(Number);
  return a < ma || (a === ma && (b < mb || (b === mb && c < mc)));
};

const checkLockfile = () => {
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf-8');
  // Declaration keys and dependency edges are both scanned: a hand-merged
  // lockfile can point an edge at a version no key declares.
  const versions = [
    ...new Set(
      [
        ...lock.matchAll(/\bhono@(\d+\.\d+\.\d+)/g),
        ...lock.matchAll(/^\s+hono:\s*(\d+\.\d+\.\d+)\s*$/gm),
      ].map((m) => m[1]),
    ),
  ];
  const stale = versions.filter(belowFixed);
  if (stale.length) {
    console.error(
      `Check failed: vulnerable hono resolved in pnpm-lock.yaml: ` +
        `${stale.join(', ')} (fixed in >=${MIN_PATCHED}, ` +
        `see GHSA-fchq-xxfc-3c5m).`,
    );
    return false;
  }
  console.log(
    `Check OK: pnpm-lock.yaml resolves hono ${
      versions.join(', ') || '(nothing)'
    } — all >=${MIN_PATCHED}.`,
  );
  return true;
};

// Only an exact version is accepted, so any other form fails loudly.
const checkOverride = () => {
  const workspace = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8');
  const pinned = workspace.match(
    /^\s*"hono@<5":\s*"?(\d+\.\d+\.\d+)"?\s*$/m,
  )?.[1];
  if (!pinned || belowFixed(pinned)) {
    console.error(
      `Check failed: the "hono@<5" override in pnpm-workspace.yaml is ` +
        `${pinned ?? 'missing'}; an exact version >=${MIN_PATCHED} is required.`,
    );
    return false;
  }
  console.log(
    `Check OK: override "hono@<5" present at ${pinned} (>=${MIN_PATCHED}).`,
  );
  return true;
};

const main = () => {
  const ok = checkLockfile() && checkOverride();
  process.exit(ok ? 0 : 1);
};

main();

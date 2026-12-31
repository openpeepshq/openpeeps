#!/usr/bin/env node

/**
 * ws advisory gate (GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr,
 * GHSA-8862-65x6-997w, GHSA-25qv-j4h4-x525 — #2577).
 *
 * Crafted traffic can exhaust a ws server or client. 6.2.9 (6.x), 7.5.16
 * (7.x) and 8.23.4 (8.x) are the first releases that fix all four. ws only
 * enters the tree through other packages, so the pnpm-workspace.yaml
 * overrides are the remediation.
 *
 * CI has no pnpm audit gate, so this pins the remediation:
 * 1. pnpm-lock.yaml resolves no ws below the patched floor of its major line
 * 2. all three overrides are still present at those floors
 *
 * Usage: node scripts/check-ws-patch.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const PATCHED_FLOOR = { 6: '6.2.9', 7: '7.5.16', 8: '8.23.4' };
const OVERRIDES = {
  'ws@<7': PATCHED_FLOOR[6],
  'ws@>=7 <8': PATCHED_FLOOR[7],
  'ws@>=8': PATCHED_FLOOR[8],
};

const staleVersion = (version) => {
  const v = version.split('.').map(Number);
  const floor = PATCHED_FLOOR[v[0]]?.split('.').map(Number);
  if (!floor) return false;
  return v[1] < floor[1] || (v[1] === floor[1] && v[2] < floor[2]);
};

const checkLockfile = () => {
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf-8');
  // Keep both regexes identical to wsOverride.test.ts. The lookbehind keeps
  // `jws@` and `@types/ws@` out. Dependency edges are scanned as well as
  // declaration keys, because a hand-merged lockfile can point one consumer
  // back at a vulnerable release.
  const versions = [
    ...new Set(
      [
        ...lock.matchAll(/(?<![\w/-])ws@(\d+\.\d+\.\d+)/g),
        ...lock.matchAll(/^\s+ws:\s*(\d+\.\d+\.\d+)/gm),
      ].map((m) => m[1]),
    ),
  ];
  const stale = versions.filter(staleVersion);
  if (stale.length) {
    console.error(
      `Check failed: vulnerable ws resolved in pnpm-lock.yaml: ${stale.join(', ')}.`,
    );
    return false;
  }
  console.log(
    `Check OK: pnpm-lock.yaml resolves ws ${versions.join(', ') || '(nothing)'}.`,
  );
  return true;
};

const checkOverrides = () => {
  const lines = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8')
    .split('\n')
    .map((line) => line.trim());
  const missing = Object.entries(OVERRIDES)
    .map(([key, floor]) => `"${key}": "${floor}"`)
    .filter((line) => !lines.includes(line));
  if (missing.length) {
    console.error(
      `Check failed: missing or changed in pnpm-workspace.yaml: ${missing.join(', ')}.`,
    );
    return false;
  }
  console.log('Check OK: all three ws overrides present.');
  return true;
};

process.exit(checkLockfile() && checkOverrides() ? 0 : 1);

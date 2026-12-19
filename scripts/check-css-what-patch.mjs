#!/usr/bin/env node

/**
 * css-what advisory gate (GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942,
 * GHSA-9j36-46c5-8qff — #2467).
 *
 * css-what 6.1.0 reached the tree through react-native-svg -> css-select
 * 5.1.0 (declares css-what ^6.1.0) and carries three moderate advisories,
 * all fixed in css-what >=8.1.0. No 15.x release of react-native-svg moves
 * to a css-select that declares css-what ^8, so the pnpm-workspace.yaml
 * override `css-what: "8.1.0"` (cross-major; css-select 5.1.0 consumes only
 * parse/SelectorType/AttributeAction, unchanged in 8.1.0) is the
 * remediation.
 *
 * Duplicate report: #2498 lists the same three advisories from a later
 * audit. Re-verified 2026-12-19 on main: the newest react-native-svg
 * (15.16.2) still declares css-select ^5.1.0, so no upstream fix has
 * shipped and the override stays the remediation; `pnpm audit` (pnpm
 * 11.1.3) reports no css-what findings on the current lockfile.
 *
 * CI has no pnpm audit gate, so this pins the remediation against
 * regression:
 * 1. no css-what below 8.1.0 is resolved anywhere in pnpm-lock.yaml
 * 2. the "css-what" override is still present in pnpm-workspace.yaml at a
 *    patched 8.1.x version — a dropped override line plus a consistently
 *    regenerated lockfile would otherwise reintroduce 6.1.0 silently
 *
 * Usage: node scripts/check-css-what-patch.mjs
 * Exits 1 if any css-what <8.1.0 is resolved or the override is missing.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const MIN_PATCHED = '8.1.0';

const parseVersion = (v) => v.split('.').map((n) => parseInt(n, 10));

const belowFixed = (version) => {
  const [a, b, c] = parseVersion(version);
  const [ma, mb, mc] = parseVersion(MIN_PATCHED);
  return a < ma || (a === ma && b < mb) || (a === ma && b === mb && c < mc);
};

const checkLockfile = () => {
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf-8');
  // Declaration keys (`css-what@x.y.z:`) and dependency edges
  // (`      css-what: x.y.z` inside an importer or snapshots entry) are both
  // scanned: a hand-edited/hand-merged lockfile can point a `css-select`
  // edge back at 6.1.0 while every declaration key already says 8.1.0, and
  // only the edges reflect what would actually be installed.
  const versions = [
    ...new Set(
      [
        ...lock.matchAll(/css-what@(\d+\.\d+\.\d+)/g),
        ...lock.matchAll(/^\s+css-what:\s*(\d+\.\d+\.\d+)\s*$/gm),
      ].map((m) => m[1]),
    ),
  ];
  const stale = versions.filter(belowFixed);
  if (stale.length) {
    console.error(
      `Check failed: vulnerable css-what resolved in pnpm-lock.yaml: ` +
        `${stale.join(', ')} (fixed in >=${MIN_PATCHED}, ` +
        `see GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff).`,
    );
    return false;
  }
  console.log(
    `Check OK: pnpm-lock.yaml resolves css-what ${
      versions.join(', ') || '(nothing)'
    } — all >=${MIN_PATCHED}.`,
  );
  return true;
};

// Intentionally conservative: this matches only a bare `css-what: "<exact
// version>"` key. A future re-point through the range-keyed form the
// workspace uses elsewhere (`"css-what@<8.1.0": "8.1.0"`) or a caret value
// (`"^8.1.0"`) is left unmatched, so the check fails loudly with "override
// is missing" rather than passing fail-open; extend the pattern alongside
// the guard, not by loosening it to accept any value.
const checkOverride = () => {
  const workspace = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8');
  const m = workspace.match(/^\s*"?css-what"?:\s*"?(\d+\.\d+\.\d+)"?\s*$/m);
  if (!m) {
    console.error(
      'Check failed: the "css-what" override is ' +
        'missing from pnpm-workspace.yaml (a bare `css-what: "x.y.z"` ' +
        'key is required; range-keyed or caret forms are intentionally ' +
        'not accepted here).',
    );
    return false;
  }
  if (belowFixed(m[1])) {
    console.error(
      `Check failed: the css-what override targets ${m[1]}, below the ` +
        `patched >=${MIN_PATCHED}.`,
    );
    return false;
  }
  console.log(
    `Check OK: override "css-what" present at ` + `${m[1]} (>=${MIN_PATCHED}).`,
  );
  return true;
};

const main = () => {
  const ok = checkLockfile() && checkOverride();
  process.exit(ok ? 0 : 1);
};

main();

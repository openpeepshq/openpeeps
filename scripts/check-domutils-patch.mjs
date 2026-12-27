#!/usr/bin/env node

/**
 * domutils advisory gate (GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr,
 * GHSA-qx47-vpjg-465w, GHSA-f3vc-4w2g-4762, GHSA-5pwf-qwq7-cwxj,
 * GHSA-pvqx-4ghw-x6gp — #2528).
 *
 * domutils 3.2.2 reached the tree through html-to-text -> htmlparser2 8/10
 * (both declare domutils ^3.2.2) and react-native-svg -> css-select 5.1.0,
 * and carries six DoS advisories (CWE-407/674/770), all fixed in
 * domutils >=4.0.3. No consumer can reach 4.x in-range — html-to-text 10.0.1
 * still declares htmlparser2 ^10.1.0, and htmlparser2 8/10 stay on domutils
 * ^3.x — so the pnpm-workspace.yaml override `domutils: "4.1.2"` (cross-major;
 * htmlparser2 8/10 import only getFeed from domutils, still exported in 4.x,
 * and react-native-svg always supplies css-select its own adapter) is the
 * remediation (issue #2528, same shape as the css-what override, #2467).
 *
 * CI has no pnpm audit gate, so this pins the remediation against
 * regression:
 * 1. no domutils below 4.0.3 is resolved anywhere in pnpm-lock.yaml
 * 2. the "domutils" override is still present in pnpm-workspace.yaml at a
 *    patched 4.0.3+ version — a dropped override line plus a consistently
 *    regenerated lockfile would otherwise reintroduce 3.2.2 silently
 *
 * Usage: node scripts/check-domutils-patch.mjs
 * Exits 1 if any domutils <4.0.3 is resolved or the override is missing.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const MIN_PATCHED = '4.0.3';

const parseVersion = (v) => v.split('.').map((n) => parseInt(n, 10));

const belowFixed = (version) => {
  const [a, b, c] = parseVersion(version);
  const [ma, mb, mc] = parseVersion(MIN_PATCHED);
  return a < ma || (a === ma && b < mb) || (a === ma && b === mb && c < mc);
};

const checkLockfile = () => {
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf-8');
  // Declaration keys (`domutils@x.y.z:`) and dependency edges
  // (`      domutils: x.y.z` inside an importer or snapshots entry) are both
  // scanned: a hand-edited/hand-merged lockfile can point a `htmlparser2`
  // edge back at 3.2.2 while every declaration key already says 4.1.2, and
  // only the edges reflect what would actually be installed.
  const versions = [
    ...new Set(
      [
        ...lock.matchAll(/domutils@(\d+\.\d+\.\d+)/g),
        ...lock.matchAll(/^\s+domutils:\s*(\d+\.\d+\.\d+)\s*$/gm),
      ].map((m) => m[1]),
    ),
  ];
  const stale = versions.filter(belowFixed);
  if (stale.length) {
    console.error(
      `Check failed: vulnerable domutils resolved in pnpm-lock.yaml: ` +
        `${stale.join(', ')} (fixed in >=${MIN_PATCHED}, ` +
        `see GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr, ` +
        `GHSA-qx47-vpjg-465w, GHSA-f3vc-4w2g-4762, ` +
        `GHSA-5pwf-qwq7-cwxj, GHSA-pvqx-4ghw-x6gp).`,
    );
    return false;
  }
  console.log(
    `Check OK: pnpm-lock.yaml resolves domutils ${
      versions.join(', ') || '(nothing)'
    } — all >=${MIN_PATCHED}.`,
  );
  return true;
};

// Intentionally conservative: this matches only a bare `domutils: "<exact
// version>"` key. A future re-point through the range-keyed form the
// workspace uses elsewhere (`"domutils@<4.0.3": "4.1.2"`) or a caret value
// (`"^4.0.3"`) is left unmatched, so the check fails loudly with "override
// is missing" rather than passing fail-open; extend the pattern alongside
// the guard, not by loosening it to accept any value.
const checkOverride = () => {
  const workspace = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8');
  const m = workspace.match(/^\s*"?domutils"?:\s*"?(\d+\.\d+\.\d+)"?\s*$/m);
  if (!m) {
    console.error(
      'Check failed: the "domutils" override is ' +
        'missing from pnpm-workspace.yaml (a bare `domutils: "x.y.z"` ' +
        'key is required; range-keyed or caret forms are intentionally ' +
        'not accepted here).',
    );
    return false;
  }
  if (belowFixed(m[1])) {
    console.error(
      `Check failed: the domutils override targets ${m[1]}, below the ` +
        `patched >=${MIN_PATCHED}.`,
    );
    return false;
  }
  console.log(
    `Check OK: override "domutils" present at ` + `${m[1]} (>=${MIN_PATCHED}).`,
  );
  return true;
};

const main = () => {
  const ok = checkLockfile() && checkOverride();
  process.exit(ok ? 0 : 1);
};

main();

/**
 * postcss-selector-parser advisory gate (GHSA-rj75-hqrm-r3gf, #2530,
 * GHSA-67xj-gfww-g738).
 *
 * @tailwindcss/typography 0.5.20 (direct dep of web + docs-site) pins
 * postcss-selector-parser at exactly 6.0.10, which carries two moderate
 * advisories: GHSA-rj75-hqrm-r3gf (quadratic-complexity flat-selector
 * parsing DoS, patched >=6.1.5) and GHSA-67xj-gfww-g738 (resource-
 * exhaustion ReDoS on selector strings, CWE-407 + CWE-1333, patched
 * >=6.1.6). No typography release moves to a patched parser, so the
 * pnpm-workspace.yaml override
 * `@tailwindcss/typography>postcss-selector-parser: "6.1.6"` is the
 * remediation for that leg; tailwindcss (^6.1.2) and postcss-nested
 * (^6.1.1) already resolved 6.1.5 — patched against rj75 but not 67xj —
 * so a floor override `postcss-selector-parser@<6.1.6: 6.1.6` bumps those
 * legs to the 6.1.6 floor for both advisories.
 *
 * CI has no pnpm audit gate, so this pins the remediation against
 * regression:
 * 1. no postcss-selector-parser below 6.1.6 is resolved anywhere in
 *    pnpm-lock.yaml
 * 2. the "@tailwindcss/typography>postcss-selector-parser" override is
 *    still present in pnpm-workspace.yaml at a patched version (the
 *    typography leg cannot move by itself), together with the
 *    `postcss-selector-parser@<6.1.6: 6.1.6` floor override that keeps
 *    every other leg patched — a dropped override line plus a
 *    consistently regenerated lockfile would otherwise reintroduce
 *    6.0.10 (typography) or 6.1.5 (other legs) silently
 *
 * Usage: node scripts/check-postcss-selector-parser-patch.mjs
 * Exits 1 if any postcss-selector-parser <6.1.6 is resolved or the
 * overrides are missing or unpatched.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const MIN_PATCHED = '6.1.6';

const parseVersion = (v) => v.split('.').map((n) => parseInt(n, 10));

const belowFixed = (version) => {
  const [a, b, c] = parseVersion(version);
  const [ma, mb, mc] = parseVersion(MIN_PATCHED);
  return a < ma || (a === ma && b < mb) || (a === ma && b === mb && c < mc);
};

const checkLockfile = () => {
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf-8');
  // Declaration keys (`postcss-selector-parser@x.y.z:`) and dependency
  // edges (`      postcss-selector-parser: x.y.z` inside a snapshots
  // entry) are both scanned: a hand-edited/hand-merged lockfile can point
  // the `@tailwindcss/typography` edge back at 6.0.10 while every
  // declaration key already says 6.1.6, and only the edges reflect what
  // would actually be installed.
  const versions = [
    ...new Set(
      [
        ...lock.matchAll(/postcss-selector-parser@(\d+\.\d+\.\d+)/g),
        ...lock.matchAll(
          /^\s+postcss-selector-parser:\s*(\d+\.\d+\.\d+)\s*$/gm,
        ),
      ].map((m) => m[1]),
    ),
  ];
  const stale = versions.filter(belowFixed);
  if (stale.length) {
    console.error(
      `Check failed: vulnerable postcss-selector-parser resolved in ` +
        `pnpm-lock.yaml: ${stale.join(', ')} (fixed in >=${MIN_PATCHED}, ` +
        `see GHSA-rj75-hqrm-r3gf, GHSA-67xj-gfww-g738).`,
    );
    return false;
  }
  console.log(
    `Check OK: pnpm-lock.yaml resolves postcss-selector-parser ` +
      `${versions.join(', ') || '(nothing)'} — all >=${MIN_PATCHED}.`,
  );
  return true;
};

// Intentionally conservative: this matches only a bare
// `"@tailwindcss/typography>postcss-selector-parser": "<exact version>"`
// key. A future re-point through a range-keyed form
// (`"@tailwindcss/typography>postcss-selector-parser@<6.1.6": "6.1.6"`)
// or a caret value (`"^6.1.6"`) is left unmatched, so the check fails
// loudly with "override is missing" rather than passing fail-open; extend
// the pattern alongside the guard, not by loosening it to accept any
// value.
const checkOverride = () => {
  const workspace = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8');
  const m = workspace.match(
    /^\s*"?@tailwindcss\/typography>postcss-selector-parser"?:\s*"?(\d+\.\d+\.\d+)"?\s*$/m,
  );
  if (!m) {
    console.error(
      'Check failed: the ' +
        '"@tailwindcss/typography>postcss-selector-parser" override is ' +
        'missing from pnpm-workspace.yaml (a bare exact-version key is ' +
        'required; range-keyed or caret forms are intentionally not ' +
        'accepted here).',
    );
    return false;
  }
  if (belowFixed(m[1])) {
    console.error(
      `Check failed: the postcss-selector-parser override targets ${m[1]}, ` +
        `below the patched >=${MIN_PATCHED}.`,
    );
    return false;
  }
  console.log(
    `Check OK: override "@tailwindcss/typography>postcss-selector-parser" ` +
      `present at ${m[1]} (>=${MIN_PATCHED}).`,
  );
  return true;
};

// Same floor-override pattern as the semver@<7.8.6 override: keeps every
// leg whose declared range admits <6.1.6 (tailwindcss ^6.1.2,
// postcss-nested ^6.1.1) at the patched version, in-range. Conservative
// match, same rationale as checkOverride above.
const checkFloorOverride = () => {
  const workspace = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8');
  const m = workspace.match(
    /^\s*"?postcss-selector-parser@<6\.1\.6"?:\s*"?(\d+\.\d+\.\d+)"?\s*$/m,
  );
  if (!m) {
    console.error(
      'Check failed: the "postcss-selector-parser@<6.1.6" floor override ' +
        'is missing from pnpm-workspace.yaml (a bare exact-version key is ' +
        'required; it is what bumps the tailwindcss and postcss-nested ' +
        'legs from 6.1.5 to the patched 6.1.6).',
    );
    return false;
  }
  if (belowFixed(m[1])) {
    console.error(
      `Check failed: the postcss-selector-parser floor override targets ` +
        `${m[1]}, below the patched >=${MIN_PATCHED}.`,
    );
    return false;
  }
  console.log(
    `Check OK: floor override "postcss-selector-parser@<6.1.6" present at ` +
      `${m[1]} (>=${MIN_PATCHED}).`,
  );
  return true;
};

const main = () => {
  const ok = checkLockfile() && checkOverride() && checkFloorOverride();
  process.exit(ok ? 0 : 1);
};

main();

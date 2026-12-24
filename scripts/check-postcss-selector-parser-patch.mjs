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
  // Invariant: keep the scanner regexes regex-for-regex identical to
  // postcssSelectorParserOverride.test.ts. Declaration keys
  // (`postcss-selector-parser@x.y.z:`) and dependency edges
  // (`      postcss-selector-parser: x.y.z` inside a snapshots entry)
  // are both scanned: a hand-edited/hand-merged lockfile can point the
  // `@tailwindcss/typography` edge back at 6.0.10 while every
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
  if (versions.length) {
    console.log(
      `Check OK: pnpm-lock.yaml resolves postcss-selector-parser ` +
        `${versions.join(', ')} — all >=${MIN_PATCHED}.`,
    );
  } else {
    // Not a failure: the override checks still hold and the companion
    // test (length > 0 assertion) is what fails loudly on a vanished
    // resolution. This line just keeps the vacuous pass from reading as
    // a clean one.
    console.log(
      'Check OK (vacuous): no postcss-selector-parser resolution found in ' +
        'pnpm-lock.yaml; the override checks below and the companion ' +
        'test still hold.',
    );
  }
  return true;
};

// Shared skeleton for the two workspace override checks. Conservative by
// design: each key must match a bare exact-version form — a future
// re-point through a range-keyed form (`"...@<6.1.6": "6.1.6"`) or a caret
// value (`"^6.1.6"`) is left unmatched, so the check fails loudly with
// "override is missing" rather than passing fail-open; extend the pattern
// alongside the guard, not by loosening it to accept any value. The
// per-key error wording stays specific — it is load-bearing.
const checkExactOverride = (workspace, regex, missingMessage, okLabel) => {
  const m = workspace.match(regex);
  if (!m) {
    console.error(`Check failed: ${missingMessage}`);
    return false;
  }
  if (belowFixed(m[1])) {
    console.error(
      `Check failed: the ${okLabel} override targets ${m[1]}, below the ` +
        `patched >=${MIN_PATCHED}.`,
    );
    return false;
  }
  console.log(
    `Check OK: ${okLabel} override present at ${m[1]} (>=${MIN_PATCHED}).`,
  );
  return true;
};

const checkOverride = () =>
  checkExactOverride(
    readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8'),
    /^\s*"?@tailwindcss\/typography>postcss-selector-parser"?:\s*"?(\d+\.\d+\.\d+)"?\s*$/m,
    'the "@tailwindcss/typography>postcss-selector-parser" override is ' +
      'missing from pnpm-workspace.yaml (a bare exact-version key is ' +
      'required; range-keyed or caret forms are intentionally not ' +
      'accepted here).',
    '"@tailwindcss/typography>postcss-selector-parser"',
  );

// Same floor-override pattern as the semver@<7.8.6 override: keeps every
// leg whose declared range admits <6.1.6 (tailwindcss ^6.1.2,
// postcss-nested ^6.1.1) at the patched version, in-range.
const checkFloorOverride = () =>
  checkExactOverride(
    readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8'),
    /^\s*"?postcss-selector-parser@<6\.1\.6"?:\s*"?(\d+\.\d+\.\d+)"?\s*$/m,
    'the "postcss-selector-parser@<6.1.6" floor override is missing from ' +
      'pnpm-workspace.yaml (a bare exact-version key is required; it is ' +
      'what bumps the tailwindcss and postcss-nested legs from 6.1.5 to ' +
      'the patched 6.1.6).',
    '"postcss-selector-parser@<6.1.6" floor',
  );

const main = () => {
  const ok = checkLockfile() && checkOverride() && checkFloorOverride();
  process.exit(ok ? 0 : 1);
};

main();

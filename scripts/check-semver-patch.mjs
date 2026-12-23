#!/usr/bin/env node

/**
 * semver advisory gate (GHSA-rfgr-cjwv-66j6 — #2524).
 *
 * semver's range parser rejects a crafted range containing a long sequence
 * of `v` or `=` characters only after quadratic work (and the parse is
 * synchronous, so it can block the event loop); the advisory is fixed in
 * semver 7.8.6 (7.x), 6.3.2 (6.x) and 5.7.3 (5.x). The tree pins vulnerable
 * releases (7.5.4/7.7.3/7.7.4/7.8.5, 6.3.1, 5.7.2) through consumers with
 * caret ranges (@typescript-eslint/typescript-estree ^7.7.3, @babel/core
 * ^6.3.1, normalize-package-data ^5.7.2, vite-plugin-dts), so the
 * range-qualified pnpm-workspace.yaml overrides
 * `"semver@<7.8.6": "7.8.6"`, `"semver@<6.3.2": "6.3.2"`,
 * `"semver@<5.7.3": "5.7.3"` are the remediation.
 *
 * CI has no pnpm audit gate, so this pins the remediation against
 * regression:
 * 1. no semver below the patched floor of its major line (7.8.6 / 6.3.2 /
 *    5.7.3) is resolved anywhere in pnpm-lock.yaml
 * 2. all three "semver@<X" overrides are still present in
 *    pnpm-workspace.yaml at those patched floors — a dropped override line
 *    plus a consistently regenerated lockfile would otherwise reintroduce
 *    the vulnerable pins silently
 *
 * Usage: node scripts/check-semver-patch.mjs
 * Exits 1 if any vulnerable semver is resolved or an override is missing.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const PATCHED_FLOOR = { 5: '5.7.3', 6: '6.3.2', 7: '7.8.6' };
const GHSAS =
  'GHSA-rfgr-cjwv-66j6 (7.x), GHSA-cjx9-8v9g-qh3m (6.x), GHSA-2xcw-5h8v-hjfh (5.x)';

const parseVersion = (v) => v.split('.').map((n) => parseInt(n, 10));

// A resolved 5.x/6.x/7.x version is stale if it is below its own major's
// first patched release. Major 4 and below predates every advisory range
// listed in GHSAS (they start at 5.x), so it is not checked — matching the
// esbuild/css-what gates' fail-closed-but-honest scope.
const staleVersion = (version) => {
  const [major] = parseVersion(version);
  const floor = PATCHED_FLOOR[major];
  if (!floor) return false;
  const [va, vb, vc] = parseVersion(version);
  const [fa, fb, fc] = parseVersion(floor);
  return (
    va < fa || (va === fa && vb < fb) || (va === fa && vb === fb && vc < fc)
  );
};

const checkLockfile = () => {
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf-8');
  // Invariant: keep the scanner regexes regex-for-regex identical to
  // semverOverride.test.ts. Declaration keys (`semver@x.y.z:`) and
  // dependency edges (`      semver: x.y.z` inside an importer or snapshots
  // entry) are both scanned: a hand-edited/hand-merged lockfile can point a
  // consumer edge back at a vulnerable pin while every declaration key
  // already says a patched version, and only the edges reflect what would
  // actually be installed.
  const versions = [
    ...new Set(
      [
        ...lock.matchAll(/semver@(\d+\.\d+\.\d+)/g),
        ...lock.matchAll(/^\s+semver:\s*(\d+\.\d+\.\d+)\s*$/gm),
      ].map((m) => m[1]),
    ),
  ];
  const stale = versions.filter(staleVersion);
  if (stale.length) {
    console.error(
      `Check failed: vulnerable semver resolved in pnpm-lock.yaml: ` +
        `${stale.join(', ')} (fixed in ${GHSAS}).`,
    );
    return false;
  }
  // An empty `versions` set prints "(nothing)" and exits 0 here — an
  // intentional divergence from semverOverride.test.ts, which fails loudly
  // on the same state (expect(versions.length).toBeGreaterThan(0)). The
  // override check below still fails on any missing "semver@<X" line, and
  // the vitest pin in the test-unit fail-fast step closes the rest of the
  // gap. If the two ever need to agree, tighten this gate to the guard's
  // stricter behavior, not the reverse.
  console.log(
    `Check OK: pnpm-lock.yaml resolves semver ${
      versions.join(', ') || '(nothing)'
    } — all at or above the patched floors.`,
  );
  return true;
};

// Range-qualified keys, exactly as the workspace declares them. The keys are
// upper-bound pins (`<7.8.6`), not the advisory's vulnerable ranges — a
// semver@8+ leg would not match them and must not need to. One key per
// major line; a missing line means that major's vulnerable pins could
// re-enter the tree on a re-resolution, so the check fails loudly instead
// of passing fail-open. Extend alongside the guard, not by loosening it.
const checkOverride = () => {
  const workspace = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf-8');
  let ok = true;
  for (const [major, floor] of Object.entries(PATCHED_FLOOR)) {
    const m = workspace.match(
      new RegExp(`^\\s*"semver@<${floor}":\\s*"(${floor})"\\s*$`, 'm'),
    );
    if (!m) {
      console.error(
        `Check failed: the "semver@<${floor}" override (major ${major}, ` +
          `patched floor ${floor}) is missing or was changed in ` +
          'pnpm-workspace.yaml.',
      );
      ok = false;
      continue;
    }
    console.log(
      `Check OK: override "semver@<${floor}" present at ${m[1]} ` +
        `(patched floor ${floor}).`,
    );
  }
  return ok;
};

const main = () => {
  const ok = checkLockfile() && checkOverride();
  process.exit(ok ? 0 : 1);
};

main();

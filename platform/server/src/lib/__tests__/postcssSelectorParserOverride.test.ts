import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

// #2530: @tailwindcss/typography@0.5.20 (direct dep of web + docs-site) pins
// postcss-selector-parser at exactly 6.0.10, which carries two moderate
// advisories — GHSA-rj75-hqrm-r3gf (quadratic-complexity flat-selector
// parsing DoS, patched >=6.1.5) and GHSA-67xj-gfww-g738 (resource-exhaustion
// ReDoS on selector strings, CWE-407 + CWE-1333, patched >=6.1.6). The
// workspace override is the remediation; this pins it so a future lockfile
// regen cannot silently re-introduce the vulnerable line.
const repoRoot = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const workspace = parse(
  readFileSync(resolve(repoRoot, 'pnpm-workspace.yaml'), 'utf8'),
) as { overrides?: Record<string, unknown> };
const lockfile = readFileSync(resolve(repoRoot, 'pnpm-lock.yaml'), 'utf8');

// Same >=6.1.6 floor comparison the .mjs gate uses, so both guard layers
// accept exactly the same version space (a future 6.2.x/6.3.x remediation
// bump passes both, and no 6.1.x below 6.1.6 slips through either).
const atLeastPatched = (version: string) => {
  const [a, b, c] = version.split('.').map(Number);
  const [x, y, z] = [6, 1, 6];
  return a > x || (a === x && (b > y || (b === y && c >= z)));
};

// The lockfile scan below intentionally mirrors
// scripts/check-postcss-selector-parser-patch.mjs (the commit-check gate)
// regex-for-regex — the same duplication the cssWhatOverride.test.ts /
// check-css-what-patch.mjs pair carries. Both must agree for the guards
// to be meaningful: a scanner fix has to be made in BOTH files in the
// same change.

describe('postcss-selector-parser override (#2530)', () => {
  it('pins @tailwindcss/typography>postcss-selector-parser to a patched release (>= 6.1.6)', () => {
    const pinned =
      workspace.overrides?.['@tailwindcss/typography>postcss-selector-parser'];
    expect(pinned).toBeTypeOf('string');
    expect(pinned as string).toMatch(/^\d+\.\d+\.\d+$/);
    expect(atLeastPatched(pinned as string)).toBe(true);
  });

  it('keeps the postcss-selector-parser@<6.1.6 floor override at the exact shipped floor', () => {
    // The scoped typography override cannot move the other legs by
    // itself: the floor override is what bumps tailwindcss (^6.1.2) and
    // postcss-nested (^6.1.1) from 6.1.5 to 6.1.6. Exact pin, not a
    // >= check: a higher value (e.g. a 7.x) would cross majors for both
    // in-range consumers and leave a future vulnerable 6.x
    // re-resolution unguarded — a deliberate floor move is a two-file
    // change (gate + test), mirroring the semver test's exact pins.
    expect(workspace.overrides?.['postcss-selector-parser@<6.1.6']).toBe(
      '6.1.6',
    );
  });

  it('resolves no postcss-selector-parser below 6.1.6 (declaration keys and dependency edges)', () => {
    const versions = [
      ...new Set(
        [
          ...lockfile.matchAll(/postcss-selector-parser@(\d+\.\d+\.\d+)/g),
          ...lockfile.matchAll(
            /^\s+postcss-selector-parser:\s*(\d+\.\d+\.\d+)\s*$/gm,
          ),
        ].map((m) => m[1]),
      ),
    ];
    // The lockfile must still mention postcss-selector-parser at all: a
    // dropped resolution has to fail loudly, not pass vacuously.
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.filter((v) => !atLeastPatched(v))).toEqual([]);
  });
});

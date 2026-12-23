import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

// #2524: semver's range parser does quadratic work on a crafted range with
// a long sequence of `v` or `=` characters (and the parse is synchronous),
// so a slow parse can block the event loop. The advisory is fixed in
// 7.8.6 (7.x), 6.3.2 (6.x) and 5.7.3 (5.x); vulnerable pins (7.5.4,
// 7.7.3/7.7.4/7.8.5, 6.3.1, 5.7.2) resolve only through consumers with
// caret ranges, so the range-qualified workspace overrides are the
// remediation. This pins them so a future lockfile regen cannot silently
// re-introduce the vulnerable line.
const repoRoot = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const workspace = parse(
  readFileSync(resolve(repoRoot, 'pnpm-workspace.yaml'), 'utf8'),
) as { overrides?: Record<string, unknown> };
const lockfile = readFileSync(resolve(repoRoot, 'pnpm-lock.yaml'), 'utf8');

// First patched release of each major line in the tree. Majors outside this
// map predate every advisory range and are not pinned.
const PATCHED_FLOOR: Record<number, [number, number, number]> = {
  5: [5, 7, 3],
  6: [6, 3, 2],
  7: [7, 8, 6],
};

const atLeast = (
  [a, b, c]: [number, number, number],
  f: [number, number, number],
) => a > f[0] || (a === f[0] && (b > f[1] || (b === f[1] && c >= f[2])));

// The lockfile scan and the floor comparison below intentionally mirror
// scripts/check-semver-patch.mjs (the commit-check gate) regex-for-regex —
// the same duplication the cssWhatOverride.test.ts / check-css-what-patch.mjs
// pair carries. Both must agree for the guards to be meaningful: a scanner
// fix (e.g. flagging a `semver@7.8.6-beta.1` prerelease key, which the
// current `\d+\.\d+\.\d+` regexes silently skip) has to be made in BOTH
// files in the same change.

describe('semver override (#2524)', () => {
  it('pins each vulnerable major line to its first patched release', () => {
    expect(workspace.overrides?.['semver@<7.8.6']).toBe('7.8.6');
    expect(workspace.overrides?.['semver@<6.3.2']).toBe('6.3.2');
    expect(workspace.overrides?.['semver@<5.7.3']).toBe('5.7.3');
  });

  it('resolves no semver below its major line’s patched floor (declaration keys and dependency edges)', () => {
    const versions = [
      ...new Set(
        [
          ...lockfile.matchAll(/semver@(\d+\.\d+\.\d+)/g),
          ...lockfile.matchAll(/^\s+semver:\s*(\d+\.\d+\.\d+)\s*$/gm),
        ].map((m) => m[1].split('.').map(Number) as [number, number, number]),
      ),
    ];
    // The lockfile must still mention semver at all: a dropped resolution
    // has to fail loudly, not pass vacuously.
    expect(versions.length).toBeGreaterThan(0);
    const belowFloor = versions.filter(
      (v) => v[0] in PATCHED_FLOOR && !atLeast(v, PATCHED_FLOOR[v[0]]),
    );
    expect(belowFloor).toEqual([]);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

// #2528: domutils@3.2.2 (via html-to-text -> htmlparser2 8/10, and via
// react-native-svg > css-select@^5.1.0) carries six DoS advisories
// (GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr, GHSA-qx47-vpjg-465w,
// GHSA-f3vc-4w2g-4762, GHSA-5pwf-qwq7-cwxj, GHSA-pvqx-4ghw-x6gp), all patched
// in >=4.0.3. No consumer can reach 4.x in-range (htmlparser2 8/10 declare
// domutils ^3.2.2; html-to-text 10.x still on the htmlparser2 <11 line), so
// the workspace override is the remediation. This pins it so a future
// lockfile regen cannot silently re-introduce the vulnerable line.
const repoRoot = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const workspace = parse(
  readFileSync(resolve(repoRoot, 'pnpm-workspace.yaml'), 'utf8'),
) as { overrides?: Record<string, unknown> };
const lockfile = readFileSync(resolve(repoRoot, 'pnpm-lock.yaml'), 'utf8');

describe('domutils override (#2528)', () => {
  it('pins domutils to a 4.x release', () => {
    const pinned = workspace.overrides?.['domutils'];
    expect(pinned).toBeTypeOf('string');
    expect(pinned as string).toMatch(/^4\./);
  });

  it('resolves no domutils below 4.0.3 (declaration keys and dependency edges)', () => {
    const versions = [
      ...new Set(
        [
          ...lockfile.matchAll(/domutils@(\d+\.\d+\.\d+)/g),
          ...lockfile.matchAll(/^\s+domutils:\s*(\d+\.\d+\.\d+)\s*$/gm),
        ].map((m) => m[1]),
      ),
    ];
    // The lockfile must still mention domutils at all: a dropped resolution
    // has to fail loudly, not pass vacuously.
    expect(versions.length).toBeGreaterThan(0);
    const belowPatched = (version) => {
      const [a, b, c] = version.split('.').map(Number);
      return a < 4 || (a === 4 && b < 0) || (a === 4 && b === 0 && c < 3);
    };
    expect(versions.filter(belowPatched)).toEqual([]);
  });
});

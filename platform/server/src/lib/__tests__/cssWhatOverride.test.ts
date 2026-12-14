import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

// #2467: css-what@6.1.0 (via react-native-svg > css-select@^5.1.0) carries
// three moderate advisories (GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942,
// GHSA-9j36-46c5-8qff), all patched in >=8.1.0. The workspace override is
// the remediation; this pins it so a future lockfile regen cannot silently
// re-introduce the vulnerable line.
const repoRoot = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const workspace = parse(
  readFileSync(resolve(repoRoot, 'pnpm-workspace.yaml'), 'utf8'),
) as { overrides?: Record<string, unknown> };
const lockfile = readFileSync(resolve(repoRoot, 'pnpm-lock.yaml'), 'utf8');

describe('css-what override (#2467)', () => {
  it('pins css-what to an 8.1.x release', () => {
    const pinned = workspace.overrides?.['css-what'];
    expect(pinned).toBeTypeOf('string');
    expect(pinned as string).toMatch(/^8\.1\./);
  });

  it('resolves no css-what below 8.1.0 (declaration keys and dependency edges)', () => {
    const versions = [
      ...new Set(
        [
          ...lockfile.matchAll(/css-what@(\d+\.\d+\.\d+)/g),
          ...lockfile.matchAll(/^\s+css-what:\s*(\d+\.\d+\.\d+)\s*$/gm),
        ].map((m) => m[1]),
      ),
    ];
    // The lockfile must still mention css-what at all: a dropped resolution
    // has to fail loudly, not pass vacuously.
    expect(versions.length).toBeGreaterThan(0);
    const belowPatched = (version) => {
      const [a, b, c] = version.split('.').map(Number);
      return a < 8 || (a === 8 && b < 1) || (a === 8 && b === 1 && c < 0);
    };
    expect(versions.filter(belowPatched)).toEqual([]);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

// #2577: ws below 6.2.9 (6.x), 7.5.16 (7.x) and 8.23.4 (8.x) has four
// high-severity DoS advisories. ws only enters the tree through other
// packages, so the workspace overrides are the remediation. This pins them so
// a lockfile regen cannot silently bring a vulnerable release back.
const repoRoot = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const workspace = parse(
  readFileSync(resolve(repoRoot, 'pnpm-workspace.yaml'), 'utf8'),
) as { overrides?: Record<string, unknown> };
const lockfile = readFileSync(resolve(repoRoot, 'pnpm-lock.yaml'), 'utf8');

const PATCHED_FLOOR: Record<number, [number, number, number]> = {
  6: [6, 2, 9],
  7: [7, 5, 16],
  8: [8, 23, 4],
};

const atLeast = (
  [, b, c]: [number, number, number],
  f: [number, number, number],
) => b > f[1] || (b === f[1] && c >= f[2]);

// The lockfile regexes are the same as in scripts/check-ws-patch.mjs (the
// commit-check gate); change both together.
describe('ws override (#2577)', () => {
  it('pins each major line to its first patched release', () => {
    expect(workspace.overrides?.['ws@<7']).toBe('6.2.9');
    expect(workspace.overrides?.['ws@>=7 <8']).toBe('7.5.16');
    expect(workspace.overrides?.['ws@>=8']).toBe('8.23.4');
  });

  it('resolves no ws below its major line’s patched floor', () => {
    const versions = [
      ...new Set(
        [
          ...lockfile.matchAll(/(?<![\w/-])ws@(\d+\.\d+\.\d+)/g),
          ...lockfile.matchAll(/^\s+ws:\s*(\d+\.\d+\.\d+)/gm),
        ].map((m) => m[1]),
      ),
    ].map((v) => v.split('.').map(Number) as [number, number, number]);
    // Fail loudly if ws disappears, instead of passing vacuously.
    expect(versions.length).toBeGreaterThan(0);
    expect(
      versions.filter(
        (v) => v[0] in PATCHED_FLOOR && !atLeast(v, PATCHED_FLOOR[v[0]]),
      ),
    ).toEqual([]);
  });
});

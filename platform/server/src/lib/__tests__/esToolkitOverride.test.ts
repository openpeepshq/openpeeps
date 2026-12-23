import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

// #2529: es-toolkit below 1.53.1 (via @fedify/* and mermaid) allows code
// injection through `template` in es-toolkit/compat (GHSA-mc5p-3gj7-h877).
// The workspace override is the remediation; this pins it so a future lockfile
// regen cannot silently re-introduce a vulnerable version.
const MIN_PATCHED = '1.53.1';
const repoRoot = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const workspace = parse(
  readFileSync(resolve(repoRoot, 'pnpm-workspace.yaml'), 'utf8'),
) as { overrides?: Record<string, unknown> };
const lockfile = readFileSync(resolve(repoRoot, 'pnpm-lock.yaml'), 'utf8');

const belowPatched = (version: string) =>
  version.localeCompare(MIN_PATCHED, 'en', { numeric: true }) < 0;

describe('es-toolkit override (#2529)', () => {
  it('pins es-toolkit to an exact patched release', () => {
    const pinned = workspace.overrides?.['es-toolkit'];
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
    expect(belowPatched(pinned as string)).toBe(false);
  });

  it('resolves no es-toolkit below 1.53.1 (declaration keys and dependency edges)', () => {
    const versions = [
      ...new Set(
        [
          ...lockfile.matchAll(/\bes-toolkit@(\d+\.\d+\.\d+)/g),
          ...lockfile.matchAll(/^\s+es-toolkit:\s*(\d+\.\d+\.\d+)\s*$/gm),
        ].map((m) => m[1]),
      ),
    ];
    // The lockfile must still mention es-toolkit at all: a dropped resolution
    // has to fail loudly, not pass vacuously.
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.filter(belowPatched)).toEqual([]);
  });
});

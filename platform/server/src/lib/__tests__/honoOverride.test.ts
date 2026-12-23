import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

// #2531: hono below 4.13.26 carries GHSA-fchq-xxfc-3c5m. The `hono@<5`
// override decides the version for every consumer, so a stale pin would
// silently undo the fix.
const repoRoot = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const workspace = parse(
  readFileSync(resolve(repoRoot, 'pnpm-workspace.yaml'), 'utf8'),
) as { overrides?: Record<string, string> };
const lockfile = readFileSync(resolve(repoRoot, 'pnpm-lock.yaml'), 'utf8');

const isPatched = (version: string) => {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  return (
    major > 4 || (major === 4 && (minor > 13 || (minor === 13 && patch >= 26)))
  );
};

describe('hono override (#2531)', () => {
  it('pins hono to a patched release', () => {
    expect(workspace.overrides?.['hono@<5']).toSatisfy(isPatched);
  });

  it('resolves no hono below 4.13.26 (declaration keys and dependency edges)', () => {
    const versions = [
      ...lockfile.matchAll(/\bhono@(\d+\.\d+\.\d+)/g),
      ...lockfile.matchAll(/^\s+hono:\s*(\d+\.\d+\.\d+)\s*$/gm),
    ].map((m) => m[1]!);
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.filter((version) => !isPatched(version))).toEqual([]);
  });
});

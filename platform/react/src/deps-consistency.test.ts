import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// #2569: pnpm can drop or re-point a lockfile entry and still report
// "Already up to date", which would silently undo a security pin.
const packageRoot = resolve(import.meta.dirname, '..');
const manifest = JSON.parse(
  readFileSync(resolve(packageRoot, 'package.json'), 'utf8'),
) as Partial<
  Record<
    'dependencies' | 'devDependencies' | 'optionalDependencies',
    Record<string, string>
  >
>;
const lockfile = readFileSync(
  resolve(packageRoot, '../../pnpm-lock.yaml'),
  'utf8',
);

const importer =
  lockfile.split('\n  platform/react:\n')[1]?.split(/\n {2}\S/)[0] ?? '';
const locked = new Map(
  [
    ...importer.matchAll(
      /^ {6}'?([^\s':]+)'?:\n {8}specifier: (\S+)\n {8}version: ([^\s(]+)/gm,
    ),
  ].map(([, name, specifier, version]) => [name, { specifier, version }]),
);
const pinned = Object.entries({
  ...manifest.dependencies,
  ...manifest.devDependencies,
  ...manifest.optionalDependencies,
}).filter(([, range]) => /^\d/.test(range));

describe('exact dependency pins', () => {
  it('include the editor and the dev dependencies', () => {
    expect(pinned.map(([name]) => name)).toEqual(
      expect.arrayContaining(['@mdxeditor/editor', '@types/react']),
    );
  });

  it.each(pinned)('%s is locked at %s', (name, version) => {
    expect(locked.get(name)).toEqual({ specifier: version, version });
  });
});

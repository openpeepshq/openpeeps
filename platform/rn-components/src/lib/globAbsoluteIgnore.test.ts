import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Behavioral regression guard for the glob 7.2.3 / 8.1.0 `pnpm patch` backport
 * of the root-anchored ignore fix (GHSA-c6wh-w8c3-cv3g, issue #2424).
 *
 * The advisory: an *absolute* `ignore` pattern is silently bypassed when the
 * `root`/`cwd` path contains braces or brackets, because glob matched the
 * pattern against the *relative* candidate path and the glob-magic in the root
 * was re-interpreted. No 7.x / 8.x release is patched (the fix landed in
 * glob >=14) and a cross-major override to 14 breaks the CJS API these
 * versions' consumers rely on, so the fix is a `pnpm patch` backport recorded
 * under `patchedDependencies` (see pnpm-workspace.yaml).
 *
 * glob is not a direct dependency of this package, so the test does not
 * `require('glob')`. It locates the patched copies in the repo-root pnpm store
 * by their version + `_patch_hash` marker — the marker only appears when the
 * patch has been applied — and runs those copies. If a store copy is missing
 * (e.g. `pnpm install` never ran) the test fails rather than silently
 * passing: the guard must exercise the patched code.
 *
 * Only the brace-cwd form is asserted. It is the advisory's headline scenario
 * and is fixed by the patch for both majors. The plain-cwd form is also fixed,
 * but the unpatched code already suppresses it there, so it does not
 * discriminate the patch; the bracket-cwd form is not neutralized by the
 * backport's `escapePath`, so it is deliberately not asserted to avoid
 * encoding an accidental invariant.
 */

const REPO_ROOT = join(__dirname, '..', '..', '..', '..');
const STORE = join(REPO_ROOT, 'node_modules', '.pnpm');

/** Glob package dir for a patched version, or null if the store lacks it. */
function patchedGlobDir(version: string): string | null {
  if (!existsSync(STORE)) return null;
  const candidates = readdirSync(STORE)
    .filter((name) => name.startsWith(`glob@${version}_patch_hash=`))
    .map((name) => join(STORE, name, 'node_modules', 'glob'));
  const present = candidates.filter((dir) =>
    existsSync(join(dir, 'package.json'))
  );
  return present.length === 1 ? present[0] : (present.sort().pop() ?? null);
}

/** The CJS `glob.sync` surface this guard needs; both majors expose it. */
interface GlobLike {
  sync(pattern: string, options: { cwd: string; ignore: string[] }): string[];
}

function loadGlob(dir: string): GlobLike {
  // Absolute require of an installed package dir (its package.json `main`);
  // `require` is a CJS global (no-require-imports is off in this package).
  return require(dir) as GlobLike;
}

/** Run the guard against one patched glob copy under a brace-containing cwd. */
function assertAbsoluteIgnoreHolds(globDir: string): void {
  const glob = loadGlob(globDir);
  // `{abs-ignore}` puts braces in the path — the form the advisory names.
  const cwd = mkdtempSync(join(tmpdir(), 'glob-{abs-ignore}-'));
  const sub = join(cwd, 'sub');
  try {
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'skip.txt'), 'x');
    writeFileSync(join(sub, 'keep.txt'), 'x');
    const absoluteIgnore = join(cwd, 'sub', 'skip.txt');
    const results = glob.sync('**', { cwd, ignore: [absoluteIgnore] });
    const hasSkip = results.some((f) =>
      f.replace(/\\/g, '/').endsWith('sub/skip.txt')
    );
    const hasKeep = results.some((f) =>
      f.replace(/\\/g, '/').endsWith('sub/keep.txt')
    );
    expect(hasKeep).toBe(true); // a sibling is listed, so the glob actually ran
    expect(hasSkip).toBe(false); // the absolute ignore must actually suppress
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe('glob absolute-ignore regression guard (#2424 GHSA-c6wh-w8c3-cv3g)', () => {
  it('locates the patched glob 7.2.3 and glob 8.1.0 store copies', () => {
    expect(patchedGlobDir('7.2.3')).not.toBeNull();
    expect(patchedGlobDir('8.1.0')).not.toBeNull();
  });

  it('glob 7.2.3: an absolute ignore is honored under a brace-cwd', () => {
    const dir = patchedGlobDir('7.2.3');
    expect(dir).not.toBeNull();
    if (dir) assertAbsoluteIgnoreHolds(dir);
  });

  it('glob 8.1.0: an absolute ignore is honored under a brace-cwd', () => {
    const dir = patchedGlobDir('8.1.0');
    expect(dir).not.toBeNull();
    if (dir) assertAbsoluteIgnoreHolds(dir);
  });
});

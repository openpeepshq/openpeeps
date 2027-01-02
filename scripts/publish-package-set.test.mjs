// Unit tests for scripts/publish-package-set.sh (issue #2598 review round 2,
// suggestion 3): the workflow's detect step must keep classifying packages
// into already-published / staged / publish and must hard-fail on an
// unusable `npm stage list --json` payload instead of silently skipping
// packages. npm is stubbed with a fake executable so no registry is
// contacted; the version reads use fixture package.json files.
//
//   node scripts/publish-package-set.test.mjs
//
// Exits non-zero on the first failing assertion, like the other
// scripts/check-* runners.

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('./publish-package-set.sh', import.meta.url),
);

let failures = 0;
function assert(name, ok, detail) {
  if (ok) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.error(`not ok - ${name}`);
    if (detail) {
      console.error(detail);
    }
  }
}

function run({ stageJson, stageFails = false, viewBehavior, packages }) {
  const dir = mkdtempSync(join(tmpdir(), 'publish-package-set-test-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  // Fake npm: `stage list --json` prints $STAGE_JSON (or fails); `view`
  // dispatches per package via the $VIEW_MODELS entries.
  writeFileSync(
    join(bin, 'npm'),
    `#!/bin/sh
if [ "$1" = "stage" ]; then
  if [ "\${STAGE_FAILS:-0}" = "1" ]; then
    echo "fake npm: stage list failed" >&2
    exit 1
  fi
  printf '%s' "$STAGE_JSON"
  exit 0
fi
pkg="$2"
ver="\${VIEW_MODELS:?}"
eval "set -- \${ver}"
while [ "$#" -gt 0 ]; do
  case "$1" in
    "$pkg") echo "$2"; exit 0 ;;
    *) shift 2 ;;
  esac
done
exit 1
`,
  );
  chmodSync(join(bin, 'npm'), 0o755);
  for (const [name, version] of [
    ['pkgA', '1.2.3'],
    ['pkgB', '4.5.6'],
    ['pkgC', '0.1.0'],
  ]) {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ version }));
  }
  return spawnSync('sh', [script], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      NPM_BIN: 'npm',
      NPM_TOKEN: 'fake-token',
      STAGE_FAILS: stageFails ? '1' : '',
      STAGE_JSON: stageJson ?? '[]',
      VIEW_MODELS: viewBehavior ?? '',
      PACKAGES: packages.join(' '),
    },
  });
}

const pkgs = ['a:pkgA:@acme/a', 'b:pkgB:@acme/b', 'c:pkgC:@acme/c'];

// 1. Already-published skip: pkgB's registry version matches its local one.
{
  const r = run({
    stageJson: '[]',
    viewBehavior: '@acme/a 9.9.9 @acme/b 4.5.6 @acme/c 0.2.0',
    packages: pkgs,
  });
  const shorts = (r.stdout.match(/bumped=(.*)/) ?? [])[1]?.trim() ?? '';
  assert('already published package is skipped', shorts === 'a c', r.stdout);
  assert(
    'already-published skip is reported',
    r.stderr.includes('b: 4.5.6 (already published) -> skip'),
    r.stderr,
  );
  assert('exit code is 0', r.status === 0, `status ${r.status}`);
}

// 2. Staged skip: pkgB's version is not on the registry yet but is staged;
// pkgA still publishes (registry version differs) and pkgC stays skipped.
{
  const r = run({
    stageJson: '[{"stageId":"abc","packageName":"@acme/b","version":"4.5.6"}]',
    viewBehavior: '@acme/a 9.9.9 @acme/b 4.0.0 @acme/c 0.1.0',
    packages: pkgs,
  });
  const shorts = (r.stdout.match(/bumped=(.*)/) ?? [])[1]?.trim() ?? '';
  assert('staged version is skipped', shorts === 'a', r.stdout);
  assert(
    'staged skip is reported',
    r.stderr.includes('b: 4.5.6 (staged, awaiting approval) -> skip'),
    r.stderr,
  );
}

// 3. Publish: pkgB's local version differs from the registry version.
{
  const r = run({
    stageJson: '[]',
    viewBehavior: '@acme/a 1.2.3 @acme/b 4.0.0 @acme/c 0.1.0',
    packages: pkgs,
  });
  const shorts = (r.stdout.match(/bumped=(.*)/) ?? [])[1]?.trim() ?? '';
  assert('changed local version is published', shorts === 'b', r.stdout);
  assert(
    'publish decision is reported',
    r.stderr.includes('b: 4.5.6 (local) != 4.0.0 (npm) -> publish'),
    r.stderr,
  );
}

// 4. Guard: a non-array stage payload must fail the step with a message.
{
  const r = run({
    stageJson: '{"error":"corrupt"}',
    viewBehavior: '@acme/a 9.9.9',
    packages: pkgs.slice(0, 1),
  });
  assert(
    'non-array stage payload fails the step',
    r.status !== 0,
    `status ${r.status}`,
  );
  assert(
    'non-array payload is printed',
    r.stderr.includes('non-array payload'),
    r.stderr,
  );
  assert('no bumped line is emitted', !r.stdout.includes('bumped='), r.stdout);
}

// 5. Guard: entries without packageName/version strings fail the step.
{
  const r = run({
    stageJson:
      '[{"stageId":"abc"},{"packageName":"@acme/b","version":"4.5.6"}]',
    viewBehavior: '@acme/a 9.9.9',
    packages: pkgs,
  });
  assert(
    'malformed entry fails the step',
    r.status !== 0,
    `status ${r.status}`,
  );
  assert(
    'malformed entry is printed',
    r.stderr.includes('without packageName/version'),
    r.stderr,
  );
}

// 6. Guard: invalid JSON fails the step instead of dying with SyntaxError.
{
  const r = run({
    stageJson: 'not json at all',
    viewBehavior: '@acme/a 9.9.9',
    packages: pkgs.slice(0, 1),
  });
  assert('invalid JSON fails the step', r.status !== 0, `status ${r.status}`);
  assert(
    'invalid JSON is printed',
    r.stderr.includes('invalid JSON'),
    r.stderr,
  );
  assert('no SyntaxError escapes', !r.stderr.includes('SyntaxError'), r.stderr);
}

if (failures > 0) {
  console.error(`publish-package-set.test: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('publish-package-set.test: all checks passed');

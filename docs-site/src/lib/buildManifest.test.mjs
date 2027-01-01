import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, expect, it } from 'vitest';

// Runs the real script: the page injects its output with
// `dangerouslySetInnerHTML`, so the sanitizer has to be wired in here (#2344).
const script = resolve(import.meta.dirname, '../../scripts/build-manifest.mjs');

const sources = {
  unsafe: [
    'before <script>alert(1)</script>',
    '<img src="x.png" onerror="alert(2)">',
    '[link](javascript:alert(3))',
    '<a href="javascript:alert(4)">raw</a>',
    'after',
  ],
  normal: [
    '# Title',
    '| a | b |\n| - | - |\n| 1 | 2 |',
    '[guide](/main/user) and [site](https://example.org)',
    '```mermaid\ngraph TD; A-->B\n```',
  ],
};
let html;

// One run for all cases: loading the compiler in a new process takes several
// seconds on CI.
beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-manifest-'));
  try {
    for (const [name, blocks] of Object.entries(sources)) {
      writeFileSync(join(dir, `${name}.md`), blocks.join('\n\n'));
    }
    const manifest = join(dir, 'manifest.json');
    execFileSync(process.execPath, [script], {
      env: {
        ...process.env,
        DOCS_CONTENT_DIR: dir,
        DOCS_MANIFEST_FILE: manifest,
      },
      stdio: 'pipe',
    });
    html = Object.fromEntries(
      JSON.parse(readFileSync(manifest, 'utf8')).docs.map((doc) => [
        doc.slug,
        doc.html,
      ]),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);

it('strips scripts, event handlers and javascript: links', () => {
  expect(html.unsafe).not.toMatch(/<script|onerror|href="javascript:/i);
  expect(html.unsafe).toContain('before');
  expect(html.unsafe).toContain('after');
});

it('keeps headings, tables, links and code languages', () => {
  expect(html.normal).toContain('<h1>Title</h1>');
  expect(html.normal).toContain('<td>1</td>');
  expect(html.normal).toContain('<a href="/main/user">guide</a>');
  expect(html.normal).toContain('href="https://example.org" target="_blank"');
  expect(html.normal).toContain('<code class="language-mermaid">');
});

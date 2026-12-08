/**
 * i18n call-site parity for the moderation mask components (issue #441).
 *
 * `scripts/check-i18n-parity.mjs` validates the locale JSON files against
 * each other, but it does not look at the component `t` call sites. A key
 * referenced only as a `defaultValue` fallback would fall
 * back to English silently (and to a missing translation in German) without
 * the JSON parity gate noticing. This sweep closes that gap for the copy this
 * PR introduces.
 *
 * It is deliberately scoped to the two files the moderation-mask feature owns
 * rather than the whole of `platform/react`: a package-wide sweep is currently
 * blocked by pre-existing `defaultValue`-only keys in unrelated files (tracked
 * separately), and this PR should not be the one to fix them. Extend `FILES`
 * as the mask feature grows.
 *
 * The locale JSONs are read from the sibling `@openpeepshq/i18n` package's
 * source (this package consumes them at runtime via the `/i18n` endpoint; the
 * byte-for-byte content is the same resource) — the same pattern as
 * `src/i18n/i18nBackend.load.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repoRoot = resolve(__dirname, '../../../../..');
const localesDir = resolve(repoRoot, 'platform/i18n/src/locales');
const FILES = [
  resolve(repoRoot, 'platform/react/src/components/admin/MaskableContent.tsx'),
  resolve(repoRoot, 'platform/react/src/pages/admin/Reports.tsx'),
] as const;

const loadLocale = (name: 'en' | 'de') =>
  JSON.parse(readFileSync(resolve(localesDir, `${name}.json`), 'utf8')) as {
    [key: string]: unknown;
  };

const lookup = (locale: Record<string, unknown>, key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      return (node as Record<string, unknown>)[part];
    }
    return undefined;
  }, locale);

/** i18n keys appearing as the first quoted argument of a `t(...)` call. */
const extractKeys = (source: string): string[] =>
  [...source.matchAll(/\bt\(\s*['"]([A-Za-z0-9.]+)['"]/g)].map((m) => m[1]);

describe('i18n call-site parity for the moderation mask (#441)', () => {
  const en = loadLocale('en');
  const de = loadLocale('de');

  const referenced = new Set<string>();
  for (const file of FILES) {
    for (const key of extractKeys(readFileSync(file, 'utf8'))) {
      referenced.add(key);
    }
  }

  it("finds the components' t() keys (guards against a vacuous sweep)", () => {
    expect(referenced.size).toBeGreaterThan(0);
    // Pin the copy this PR introduced so a refactor that drops these keys is
    // not silently "covered".
    for (const sentinel of [
      'admin.moderation.mask.reveal',
      'admin.moderation.reportList.goToPostConfirm.title',
      'admin.moderation.reportList.profileHeading',
    ]) {
      expect(referenced, `expected ${sentinel} to be referenced`).toContain(
        sentinel,
      );
    }
  });

  it('every referenced key resolves to a non-empty string in en and de', () => {
    const problems = [...referenced].flatMap((key) =>
      (['en', 'de'] as const)
        .map((locale) => {
          const value = lookup(locale === 'en' ? en : de, key);
          return typeof value === 'string' && value.trim() !== ''
            ? null
            : `${key} missing/empty in ${locale}`;
        })
        .filter((p): p is string => p !== null),
    );
    expect(problems).toEqual([]);
  });
});

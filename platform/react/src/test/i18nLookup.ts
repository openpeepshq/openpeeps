import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Shared by the web component tests that stub `../../i18n` with an en.json
// lookup: resolves a dot-path key to its string value in en.json (the same
// file real i18next would load), or undefined for non-string/missing keys.
// Lives in `src/test` so the lookup stays one definition for every test that
// needs locale copy.
const en = JSON.parse(
  readFileSync(resolve(__dirname, '../../../i18n/src/locales/en.json'), 'utf8'),
) as Record<string, unknown>;

export const lookup = (key: string): string | undefined => {
  let cur: unknown = en;
  for (const part of key.split('.')) {
    cur =
      cur && typeof cur === 'object'
        ? (cur as Record<string, unknown>)[part]
        : undefined;
  }
  return typeof cur === 'string' ? cur : undefined;
};

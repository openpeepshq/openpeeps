/**
 * en/de lockstep pin for the four value-only "block" strings (issue #2574
 * round-2 suggestion 2). These keys were *reworded* (not renamed) in the
 * rename PR, so a renamed-key regression is already caught by the render
 * tests that read `en.json`. The gap this closes is the German value: the
 * strict i18n parity gate only checks that a key *exists* in `de.json`, not
 * what its value is. If `de.json` silently drifted back to removal wording
 * ("entfernt") or to a stale value, nothing would fail — so the shipped
 * English and German values are pinned here against both locale files.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readLocale = (file: string): Record<string, unknown> =>
  JSON.parse(
    readFileSync(
      resolve(__dirname, `../../../../i18n/src/locales/${file}`),
      'utf8',
    ),
  );

const en = readLocale('en.json');
const de = readLocale('de.json');

const lookup = (
  loc: Record<string, unknown>,
  key: string,
): string | undefined => {
  let cur: unknown = loc;
  for (const part of key.split('.')) {
    cur =
      cur && typeof cur === 'object'
        ? (cur as Record<string, unknown>)[part]
        : undefined;
  }
  return typeof cur === 'string' ? cur : undefined;
};

// Key -> the shipped value in each locale. Pinned to the exact user-facing
// copy so a drift in either language (a reword, a reversion to "removed", or
// a missing translation) fails here.
const blockCopy: Array<{ key: string; en: string; de: string }> = [
  {
    key: 'jams.chat.wasRemoved',
    en: 'was blocked from the jam',
    de: 'wurde aus dem Jam blockiert',
  },
  {
    key: 'jams.room.removedFromJam',
    en: 'You were blocked from this jam.',
    de: 'Sie wurden aus diesem Jam blockiert.',
  },
  {
    key: 'jams.people.banned',
    en: 'BLOCKED',
    de: 'BLOCKIERT',
  },
  {
    key: 'error.jamBanned',
    en: 'You have been blocked from this jam and cannot rejoin.',
    de: 'Sie wurden aus diesem Jam blockiert und können nicht mehr teilnehmen.',
  },
];

describe('jam "block" copy is in en/de semantic lockstep (#2574 round-2 #2)', () => {
  it.each(blockCopy)(
    'shipped value for $key matches in en and de',
    ({ key, en: enVal, de: deVal }) => {
      expect(lookup(en, key)).toBe(enVal);
      expect(lookup(de, key)).toBe(deVal);
    },
  );
});

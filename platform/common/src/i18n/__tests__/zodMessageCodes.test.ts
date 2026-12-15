import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ALL_ZOD_MESSAGE_CODES,
  DEFAULT_ZOD_MESSAGES,
  ZOD_MESSAGE_CODES,
  isZodMessageCode,
} from '../zodMessageCodes';

const here = dirname(fileURLToPath(import.meta.url));
const enLocalePath = join(
  here,
  '..',
  '..',
  '..',
  '..',
  'i18n',
  'src',
  'locales',
  'en.json',
);

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const leafKeys = (value: unknown, prefix = ''): string[] =>
  isObject(value)
    ? Object.entries(value).flatMap(([key, child]) =>
        leafKeys(child, prefix ? `${prefix}.${key}` : key),
      )
    : [prefix];

const enValidationLeaves = () => {
  const en = JSON.parse(readFileSync(enLocalePath, 'utf-8')) as JsonObject;
  return leafKeys(en.validation);
};

/** `en.json` value at a `validation.*` leaf (used for copy-sync checks). */
const enLeafValue = (code: string): string => {
  const en = JSON.parse(readFileSync(enLocalePath, 'utf-8')) as JsonObject;
  let node: unknown = en.validation;
  for (const part of code.replace(/^validation\./, '').split('.')) {
    node = (node as JsonObject)[part];
  }
  return node as string;
};

describe('zodMessageCodes', () => {
  it('every code has a non-empty English fallback', () => {
    for (const code of ALL_ZOD_MESSAGE_CODES) {
      expect(code.startsWith('validation.')).toBe(true);
      expect(DEFAULT_ZOD_MESSAGES[code].trim().length).toBeGreaterThan(0);
    }
  });

  it('the code set matches the en.json validation.* leaf keys (no orphans)', () => {
    const localeKeys = new Set(enValidationLeaves());
    const codes = [...ALL_ZOD_MESSAGE_CODES].map((c) => c);
    expect(codes.sort()).toEqual(
      [...localeKeys].map((key) => `validation.${key}`).sort(),
    );
  });

  it('isZodMessageCode recognizes codes and rejects everything else', () => {
    for (const code of ALL_ZOD_MESSAGE_CODES) {
      expect(isZodMessageCode(code)).toBe(true);
    }
    for (const notACode of [
      'validation.unknown.key',
      'validation.password.min ',
      'PASSWORDS DO NOT MATCH',
      'Handle is reserved',
      '',
      null,
      undefined,
      42,
    ]) {
      expect(isZodMessageCode(notACode)).toBe(false);
    }
  });

  it('ZOD_MESSAGE_CODES values are all unique', () => {
    const values = Object.values(ZOD_MESSAGE_CODES);
    expect(new Set(values).size).toBe(values.length);
  });

  it('every fallback mirrors its en.json leaf, with placeholders preserved', () => {
    // The registry comment requires DEFAULT_ZOD_MESSAGES to "mirror the
    // en.json value" — this pins it. Placeholders are compared structurally:
    // a code whose copy gains or loses a {{token}} must fail here even when
    // the surrounding prose drifts, because interpolation is wire-visible
    // through the client's t(key, parameters) call.
    const placeholder = (s: string): string[] =>
      [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
    for (const code of ALL_ZOD_MESSAGE_CODES) {
      const fallback = DEFAULT_ZOD_MESSAGES[code];
      const locale = enLeafValue(code);
      expect(placeholder(fallback), code).toEqual(placeholder(locale));
      expect(fallback.replace(/\{\{\w+\}\}/g, 'X'), code).toBe(
        locale.replace(/\{\{\w+\}\}/g, 'X').trim(),
      );
    }
  });
});

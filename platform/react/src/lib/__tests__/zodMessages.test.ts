import i18next, { type TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ZOD_MESSAGES, loginRequestSchema } from '@openpeepshq/common';
import {
  localizeValidationMessage,
  localizingZodResolver,
} from '../zodMessages';

// A fixed-`en` translator whose bundle intentionally omits
// `validation.email.invalid` (to exercise the DEFAULT_ZOD_MESSAGES fallback)
// but includes `validation.password.min` (to exercise the localized path).
const i18n = i18next.createInstance();
i18n.init({
  resources: {
    en: {
      translation: { 'validation.password.min': 'At least 8 characters!' },
    },
  },
  lng: 'en',
  fallbackLng: 'en',
  initImmediate: false,
});
const t = i18n.getFixedT('en') as TFunction;

describe('localizeValidationMessage', () => {
  it('translates a code that has a locale entry', () => {
    expect(localizeValidationMessage('validation.password.min', t)).toBe(
      'At least 8 characters!',
    );
  });

  it('falls back to the English copy when the locale key is missing', () => {
    expect(localizeValidationMessage('validation.email.invalid', t)).toBe(
      DEFAULT_ZOD_MESSAGES['validation.email.invalid'],
    );
  });

  it('passes non-code messages through unchanged', () => {
    for (const passthrough of [
      "This email/password combination doesn't match a valid account.",
      'Handle is reserved',
      'A screen-composed t() string',
      '',
    ]) {
      expect(localizeValidationMessage(passthrough, t)).toBe(passthrough);
    }
  });
});

describe('localizingZodResolver', () => {
  it('keeps valid values and maps field errors to localized copy', async () => {
    const resolver = localizingZodResolver(loginRequestSchema, t);

    const ok = await resolver(
      { email: 'ada@example.com', password: 'password123' },
      undefined,
      {},
    );
    expect(ok.values).toEqual({
      email: 'ada@example.com',
      password: 'password123',
    });
    expect(ok.errors).toEqual({});

    const bad = await resolver({ email: '', password: 'short' }, undefined, {});
    expect(bad.errors).toMatchObject({
      // locale key missing -> English fallback
      email: {
        message: DEFAULT_ZOD_MESSAGES['validation.email.invalid'],
      },
      // locale key present -> localized copy
      password: { message: 'At least 8 characters!' },
    });
  });
});

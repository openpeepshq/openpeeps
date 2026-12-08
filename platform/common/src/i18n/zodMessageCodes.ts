/**
 * Language-neutral codes emitted as the `message` of front-end Zod validation
 * schemas (see `types/api.ts` and `types/models.ts`).
 *
 * A code is also its i18n key (e.g. `validation.password.min`). The client maps
 * each code to localized copy and falls back to {@link DEFAULT_ZOD_MESSAGES}
 * (the English copy) when the key is missing — the same fallback semantics as
 * `apiErrorMessage`. The server keeps validating independently and never
 * surfaces these strings to a user (they only ride on the Riddl 400 body), so
 * the wire contract (error `key`/`path`) is unchanged; only the human-readable
 * message text moves from hardcoded English prose to a stable code.
 *
 * Some validation concepts (handle reserved, password same-as-current) are
 * deliberately NOT codes here: they keep their existing wire sentinel
 * (`HANDLE_RESERVED_MESSAGE`) or already have screen-level localized keys
 * (`profile.form.handleReserved`, `settings.account.samePasswordError`), so
 * routing them through a new code would duplicate copy.
 */

export const ZOD_MESSAGE_CODES = {
  passwordMin: 'validation.password.min',
  emailInvalid: 'validation.email.invalid',
  handleInvalid: 'validation.handle.invalid',
  passwordMismatch: 'validation.password.mismatch',
  privacyAgree: 'validation.privacy.agree',
  passwordRequiredOld: 'validation.password.requiredOld',
  focusCoordinates: 'validation.focus.coordinates',
  required: 'validation.required',
  invalidJson: 'validation.invalidJson',
  bodyRequired: 'validation.bodyRequired',
} as const;

export type ZodMessageCode =
  (typeof ZOD_MESSAGE_CODES)[keyof typeof ZOD_MESSAGE_CODES];

/** All codes as a stable array (object insertion order). */
export const ALL_ZOD_MESSAGE_CODES: ZodMessageCode[] =
  Object.values(ZOD_MESSAGE_CODES);

const ZOD_CODE_SET: ReadonlySet<string> = new Set(ALL_ZOD_MESSAGE_CODES);

/** True when `value` is one of the language-neutral validation codes. */
export const isZodMessageCode = (value: unknown): value is ZodMessageCode =>
  typeof value === 'string' && ZOD_CODE_SET.has(value);

/**
 * English fallback copy for every code (the minimum is a fixed 8 in the
 * credential schemas, so the copy states it directly). If that minimum ever
 * changes, update both the schema and this copy.
 */
export const DEFAULT_ZOD_MESSAGES: Record<ZodMessageCode, string> = {
  'validation.password.min': 'Password must be at least 8 characters',
  'validation.email.invalid': 'Enter a valid email address',
  'validation.handle.invalid':
    'Handle must be 1–16 characters: letters, numbers, underscores, or hyphens (no spaces or punctuation)',
  'validation.password.mismatch': 'Passwords do not match',
  'validation.privacy.agree': 'You must agree to the privacy policy',
  'validation.password.requiredOld':
    'You must provide your old password to change your password or email',
  'validation.focus.coordinates': 'Focus must be "<integer>,<integer>"',
  'validation.required': 'This field is required',
  'validation.invalidJson': 'Request body must be valid JSON',
  'validation.bodyRequired':
    'A JSON body with the current password is required',
};

/**
 * Language-neutral codes emitted as the `message` of front-end Zod validation
 * schemas (see `types/api.ts` and `types/models.ts`) and as the `errorKey` of
 * server-side rejections (see `platform/server` and `platform/core`).
 *
 * A code is also its i18n key (e.g. `validation.password.min`). The client maps
 * each code to localized copy and falls back to {@link DEFAULT_ZOD_MESSAGES}
 * (the English copy) when the key is missing — the same fallback semantics as
 * `apiErrorMessage`. The server keeps validating independently and never
 * surfaces these strings to a user (they only ride on the Riddl 400 body), so
 * the wire contract (error `key`/`path`) is unchanged; only the human-readable
 * message text moves from hardcoded English prose to a stable code.
 *
 * The set must cover every `validation.*` leaf in `platform/i18n`'s locales —
 * `zodMessageCodes.test.ts` enforces that exact equality. Server-only keys
 * (reactions, media, stream, vod, invite links, admin config) belong here too:
 * clients resolve the `errorKey` on the wire body through `t()` with the same
 * English fallback, so the registry — not just the Zod-emitted subset — is the
 * source of truth for what is translatable.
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
  fileRequired: 'validation.fileRequired',
  reactionsInvalid: 'validation.reactions.invalid',
  reactionsEmojiTooLong: 'validation.reactions.emojiTooLong',
  reactionsTooMany: 'validation.reactions.tooMany',
  adminConfigForbiddenHandles: 'validation.adminConfig.forbiddenHandles',
  adminConfigForbiddenHandlesList:
    'validation.adminConfig.forbiddenHandlesList',
  currentPasswordIncorrect: 'validation.currentPassword.incorrect',
  mediaContent: 'validation.media.content',
  mediaInvalidId: 'validation.media.invalidId',
  mediaUnsupportedImage: 'validation.media.unsupportedImage',
  mediaVoiceNoteLimit: 'validation.media.voiceNoteLimit',
  mediaOversize: 'validation.media.oversize',
  streamRtmpUrl: 'validation.stream.rtmpUrl',
  occurrenceInvalid: 'validation.occurrence.invalid',
  vodUrl: 'validation.vod.url',
  inviteLinkMaxUsesOrExpiresAtRequired:
    'validation.inviteLink.maxUsesOrExpiresAtRequired',
  inviteLinkMaxUsesBelowRedemptions:
    'validation.inviteLink.maxUsesBelowRedemptions',
  autoFollowUnknownHandles: 'validation.autoFollow.unknownHandles',
  adminConfigProfileFieldKeys: 'validation.adminConfig.profileFieldKeys',
  adminConfigAutoFollowHandles: 'validation.adminConfig.autoFollowHandles',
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
 * English fallback copy for every code. For the Zod-emitted codes this is the
 * field-error copy; for the server-only codes it mirrors the en.json value the
 * server composes. Keep both in sync with `platform/i18n`'s locales.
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
  'validation.fileRequired': 'A file is required for this upload',
  'validation.reactions.invalid': 'Post reactions must be a list of emojis',
  'validation.reactions.emojiTooLong':
    'Post reactions must each be at most 32 characters',
  'validation.reactions.tooMany':
    'Post reactions must contain at most 64 emojis',
  'validation.adminConfig.forbiddenHandles':
    'Forbidden usernames must be 1–16 letters, numbers, underscores, or hyphens',
  'validation.adminConfig.forbiddenHandlesList':
    'Forbidden usernames must be a list of strings',
  'validation.currentPassword.incorrect':
    'The current password you entered is incorrect',
  'validation.media.content': 'This media file violates the upload rules.',
  'validation.media.invalidId': 'Invalid media id',
  'validation.media.unsupportedImage': "This file isn't a supported image.",
  'validation.media.voiceNoteLimit': 'Audio exceeds the 90s voice-note limit.',
  'validation.media.oversize':
    'File exceeds the maximum upload size of {{max}} MB.',
  'validation.stream.rtmpUrl': 'Invalid RTMP URL',
  'validation.occurrence.invalid': 'Invalid occurrence',
  'validation.vod.url': 'url must be a storage url served by this server',
  'validation.inviteLink.maxUsesOrExpiresAtRequired':
    'maxUses or expiresAt is required',
  'validation.inviteLink.maxUsesBelowRedemptions':
    'Number of uses cannot be lower than the number of accounts that already joined',
  'validation.autoFollow.unknownHandles': 'Unknown auto-follow handles.',
  'validation.adminConfig.profileFieldKeys':
    'Profile field keys must be non-empty',
  'validation.adminConfig.autoFollowHandles':
    'Auto-follow handles must be a list of strings',
};

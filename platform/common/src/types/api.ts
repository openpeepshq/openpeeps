import { z } from 'zod';
import { ZOD_MESSAGE_CODES } from '../i18n/zodMessageCodes';
import {
  notificationStatsSchema,
  pushNotificationSchema,
  type PushNotification,
} from './notifications';
import {
  AccessToken,
  accessTokenSchema,
  accountInteractionsSchema,
  accountNameSchema,
  federatedHandleSchema,
  accountSchema,
  answerSchema,
  applicationDataSchema,
  groupDataSchema,
  GroupRoleData,
  groupRoleSchema,
  groupSchema,
  guestDataSchema,
  hashtagSchema,
  InviteLink,
  inviteLinkSchema,
  jamRecordingStatusSchema,
  latLngSchema,
  locationSchema,
  type MediaAttachment,
  mediaAttachmentSchema,
  mentionDataSchema,
  postDataInputUnionSchema,
  postDataUnionSchema,
  postTypeSchema,
  profileDataSchema,
  profileStatsSchema,
  questionSchema,
  reactionDataSchema,
  roleDataSchema,
  Report,
  reportDataSchema,
  reportSchema,
  resourceSchema,
  rsvpSchema,
  Scope,
  scopeSchema,
  VisibilityType,
  visibilityTypeSchema,
} from './models';
import { groupWithMetaSchema } from './internal';
import { communityConfigSchema } from './config';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

/**
 * The server's error wire contract (Phase 3 of the error-standardization
 * effort, issue #86/#1917). Every error response body the server emits is
 * normalized to this shape at the API edge: `success` is the machine signal
 * (always `false`), `message` is either the `errorKey` itself (legacy
 * clients resolve it verbatim, modern ones through `t()`; issue #2472) or a
 * human-readable fallback, and `errorKey` is an optional i18n key the client
 * resolves with `t()`.
 */
export const apiErrorResponseBodySchema = z.object({
  success: z.literal(false),
  message: z.string(),
  errorKey: z.string().optional(),
  /** HTTP status of the error response (kept for `apiErrorMessage`'s
   * localized 401/403/404/5xx fallback copy; dropped in Phase 4). */
  status: z.number().int().optional(),
  /** Template values for the `errorKey` copy, forwarded verbatim so the
   * client re-renders the translated string with `t(errorKey, parameters)`
   * (e.g. 413 `validation.media.oversize` with `{ max }`; dropped in
   * Phase 4). */
  parameters: z.record(z.string(), z.unknown()).optional(),
});
export type ApiErrorResponseBody = z.infer<typeof apiErrorResponseBodySchema>;

/**
 * @deprecated Use `apiErrorResponseBodySchema` instead; this alias exists so
 * pre-existing references keep resolving to the same wire contract.
 */
export const errorResponseBodySchema = apiErrorResponseBodySchema;
export type ErrorResponseBody = ApiErrorResponseBody;

export const publicAccountSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    emailValidated: z.boolean().default(false),
  })
  .openapi('Account', { type: 'object' });
export type PublicAccount = z.infer<typeof publicAccountSchema>;

/** Role identity on public profiles — capabilities stay internal. */
export const publicRoleSchema = roleDataSchema.pick({
  key: true,
  displayName: true,
});
export type PublicRole = z.infer<typeof publicRoleSchema>;

export const publicProfileSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(['local', 'guest', 'federated']),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  deletedAt: z.string().datetime().nullable().optional(),
  handle: federatedHandleSchema,
  avatar: z.string().url().nullable().optional(),
  header: z.string().url().nullable().optional(),
  displayName: z.string().max(30).optional(),
  bio: z.string().optional(),
  location: locationSchema.optional(),
  locked: z.boolean().optional(),
  bot: z.boolean().optional(),
  discoverable: z.boolean().optional(),
  roles: publicRoleSchema.array().optional(),
  memberships: z
    .array(
      groupRoleSchema.extend({
        group: groupSchema,
      }),
    )
    .optional()
    .transform((memberships) =>
      memberships?.filter((m) =>
        m.group.capabilities?.none?.add?.includes('core-groups-read'),
      ),
    ),
  fields: z
    .array(
      z.object({
        name: z.string().max(255).min(1),
        value: z.string().max(255),
      }),
    )
    .max(4)
    .optional(),
  profileStats: profileStatsSchema.optional(),
  pinnedPostId: z.string().optional(),
  blockedByMe: z.boolean().optional(),
  /**
   * Present for federated (remote) profiles so the UI can show the full
   * `@handle@domain` identity and deep-link to the remote profile.
   */
  activityPub: z
    .object({
      domain: z.string().min(4),
    })
    .optional(),
});

export type PublicProfile = z.infer<typeof publicProfileSchema>;

export const publicAccessTokenSchema = accessTokenSchema
  .omit({ signedToken: true })
  .extend({
    ownedBy: publicProfileSchema.optional(),
    scopes: z.array(scopeSchema).optional(),
  })
  .openapi('PublicAccessToken');

export type PublicAccessToken = Omit<AccessToken, 'signedToken'> & {
  ownedBy?: PublicProfile;
  scopes?: Scope[];
};

export const jamParticipantProfileSchema = publicProfileSchema.extend(
  guestDataSchema.partial().shape,
);

export const mentionWithPublicProfileSchema = mentionDataSchema.extend({
  profile: publicProfileSchema,
});
export type MentionWithPublicProfile = z.infer<
  typeof mentionWithPublicProfileSchema
>;

export const entryWithPublicProfileSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('create'),
    data: postDataUnionSchema,
    profile: publicProfileSchema,
    createdAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('edit'),
    data: postDataUnionSchema,
    profile: publicProfileSchema,
    createdAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('delete'),
    data: z.any(),
    profile: publicProfileSchema,
    createdAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('answer'),
    data: answerSchema,
    profile: publicProfileSchema,
    createdAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('rsvp'),
    data: rsvpSchema,
    profile: publicProfileSchema,
    createdAt: z.string().datetime(),
  }),
]);

export type EntryWithPublicProfile = z.infer<
  typeof entryWithPublicProfileSchema
>;

const reactionWithPublicProfileSchema = reactionDataSchema.extend({
  profile: publicProfileSchema,
});
export type ReactionWithPublicProfile = z.infer<
  typeof reactionWithPublicProfileSchema
>;

const repostWithPublicProfileSchema = z.object({
  profile: publicProfileSchema,
  createdAt: z.string().datetime(),
});
export type RepostWithPublicProfile = z.infer<
  typeof repostWithPublicProfileSchema
>;

const publicReplyPostObject = z.object({
  id: z.string(),
  type: postTypeSchema,
  profile: publicProfileSchema,
  data: postDataUnionSchema,
  entries: entryWithPublicProfileSchema.array(),
  createdAt: z.string().datetime(),
  deletedAt: z.string().datetime().optional().nullable(),
  visibility: visibilityTypeSchema,
  group: groupWithMetaSchema.optional().nullable(),
  audience: z.array(publicProfileSchema).optional().nullable(),
  seen: z.boolean().optional(),
  inReplyToId: z.string().optional().nullable(),
  hidden: z.boolean().optional(),
  /** ISO publish timestamp. Absent/undefined while the post is a draft. */
  publishedAt: z.string().datetime().optional().nullable(),
  /** True while the post is an unpublished draft (visible to the creator only). */
  isDraft: z.boolean().optional(),
});
export const publicReplyPostSchema = publicReplyPostObject.extend({
  replyTo: publicReplyPostObject.optional().nullable(),
});
export type PublicReplyPost = z.infer<typeof publicReplyPostSchema>;

export const publicApplicationSchema = applicationDataSchema.pick({
  name: true,
  website: true,
});
export type PublicApplication = z.infer<typeof publicApplicationSchema>;

const publicRsvpSchema = rsvpSchema.extend({
  profile: publicProfileSchema,
  createdAt: z.string().datetime(),
});
export type PublicRsvp = z.infer<typeof publicRsvpSchema>;

const basePublicPostSchema = publicReplyPostSchema.extend({
  repostCount: z.number(),
  replyCount: z.number(),
  reactions: reactionWithPublicProfileSchema.array(),
  /** Capped lean list of who reposted (most recent). Count stays in repostCount. */
  reposts: repostWithPublicProfileSchema.array(),
  /** Newest conversation descendants for a nested timeline preview. */
  latestReplies: publicReplyPostSchema.array().optional(),
  latestRepliesHasMore: z.boolean().optional(),
  /** Last reply on the conversation root; feeds sort by this. */
  lastActivityAt: z.string().datetime().optional(),
  application: publicApplicationSchema.optional(),
  mentions: z.array(mentionWithPublicProfileSchema),
  tags: z.array(hashtagSchema),
  groupId: z.string().optional().nullable(),
  groupDiscoverable: z.boolean().optional().nullable(),
  updatedAt: z.string().datetime(),
  accountInteractions: accountInteractionsSchema.optional(),
  /** Co-organizer profiles (events only); the UI manages the list off this field. */
  coOrganizers: z.array(publicProfileSchema).optional().nullable(),
  rsvps: publicRsvpSchema.array(),
  seen: z.boolean().optional(),
  occurrenceRecurrenceId: z.string().datetime().optional(),
  occurrenceStart: z.string().datetime().optional(),
  occurrenceEnd: z.string().datetime().optional(),
});

const withReplyPostSchema = basePublicPostSchema.extend({
  inReplyToId: z.string().optional().nullable(),
  replyTo: publicReplyPostSchema.optional().nullable(),
});

export const publicPostSchema = withReplyPostSchema
  .extend({
    repost: basePublicPostSchema.optional().nullable(),
  })
  .openapi('Post');
export type PublicPost = z.infer<typeof publicPostSchema>;
export type PublicPostInput = z.input<typeof publicPostSchema>;

export const publicJamEventSchema = z.object({
  jamId: z.string(),
  type: z.enum(['message', 'reaction', 'attendance', 'active']),
  content: z.string(),
  sender: z.object({
    profile: publicProfileSchema.extend({
      email: z.string().email().optional(),
    }),
    participantId: z.string(),
  }),

  joinTime: z.string().datetime().optional(),
  leaveTime: z.string().datetime().optional(),
});

export type PublicJamEvent = z.infer<typeof publicJamEventSchema>;

export const publicNotificationSchema = z.object({
  id: z.string().uuid(),
  type: z.string(),
  seen: z.boolean().optional(),
  read: z.boolean().optional(),
  createdAt: z.string().datetime(),
  senderProfile: publicProfileSchema.nullable().optional(),
  group: groupSchema.nullable().optional(),
  post: publicPostSchema.nullable().optional(),
  data: z.any().optional(),
});
export type PublicNotification = z.infer<typeof publicNotificationSchema>;

export const publicGroupMemberSchema = groupRoleSchema.extend({
  profile: publicProfileSchema,
});

export interface PublicGroupMember extends GroupRoleData {
  profile: PublicProfile;
}

export const accountCreationDataSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  emailValidated: z.boolean().optional(),
  inviteCode: z.string().optional(),
  profile: z.object({
    handle: z.string().min(4).max(255),
    avatar: z.string().url().optional(),
    displayName: profileDataSchema.shape.displayName,
    bot: profileDataSchema.shape.bot,
  }),
});

export type AccountCreationData = z.infer<typeof accountCreationDataSchema>;

export const accountUpdateDataSchema = z.object({
  account: accountSchema,
  email: z.string().email().optional(),
  password: z.string().min(8).optional(),
  emailValidated: z.boolean().optional(),
});

export type AccountUpdateData = z.infer<typeof accountUpdateDataSchema>;

export type OpenpeepsErrorCode = 404 | 500 | 409 | 422 | 403 | 401;
export interface OpenpeepsErrorData {
  code?: OpenpeepsErrorCode;
  errorKey: string;
  parameters?: Record<string, unknown>;
}
export interface OpenpeepsError extends OpenpeepsErrorData {
  __allPeepError__: true;
}

export const serverInfoSchema = z.object({
  version: z.string(),
  /** Optional CI/image build identifier (`BUILD`). */
  build: z.string().optional(),
  environment: z.string(),
  publicContent: z.boolean(),
  /** Whether this instance syncs with the wider ActivityPub network. Public, sanitized — no peer/allowlist data. */
  federation: z.object({ active: z.boolean() }),
  /** Process start time (ISO). */
  startedAt: z.iso.datetime(),
  uptimeSeconds: z.number().nonnegative(),
  /** Local media-folder size and volume free space; null when unreadable. */
  disk: z
    .object({
      folderBytes: z.number().nonnegative(),
      freeBytes: z.number().nonnegative(),
      totalBytes: z.number().nonnegative(),
    })
    .nullable(),
  /** Latest post view (`post_seen.created_at`); null if none yet. */
  lastAccessed: z.iso.datetime().nullable(),
  maxProfiles: z.number().int().nonnegative().optional(),
  /** Maximum accepted upload size in bytes (= media.maxUploadMb MiB). */
  maxUploadSize: z.number().int().positive(),
  communityConfig: communityConfigSchema,
  jams: z.object({
    livekit: z.object({
      url: z.string(),
      enabled: z.boolean(),
      recordingEnabled: z.boolean(),
    }),
  }),
  vapid: z.object({
    publicKey: z.string().optional(),
  }),
  sentryConfig: z.object({
    enabled: z.boolean(),
    dsn: z.string().optional(),
    replayEnabled: z.boolean().optional(),
  }),
  payments: z.object({
    stripe: z.object({
      paidMembership: z.object({
        enabled: z.boolean(),
      }),
    }),
  }),
  sso: z
    .object({
      onlySSO: z.boolean().optional(),
      generic: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          loginLink: z.string(),
        }),
      ),
      oidc: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
        }),
      ),
    })
    .optional(),
});

export type ServerInfo = z.infer<typeof serverInfoSchema>;

export const unseenPostCountsSchema = z.object({
  groups: z.record(z.string(), z.number()),
  direct: z.record(z.string(), z.number()),
});
export type UnseenPostCounts = z.infer<typeof unseenPostCountsSchema>;

export const pushPayloadSchema = z.object({
  notification: pushNotificationSchema,
  notificationStats: notificationStatsSchema,
});
export type PushPayload = z.infer<typeof pushPayloadSchema>;

export const webhookDataSchema = z.object({
  type: z.literal('pushNotification'),
  payload: pushPayloadSchema,
});
export type WebhookData = z.infer<typeof webhookDataSchema>;

export const webhookKeyResponseSchema = z.object({
  publicKey: z.string(),
});
export type WebhookKeyResponse = z.infer<typeof webhookKeyResponseSchema>;
export const webhookVerifyRequestSchema = z.object({
  token: z.string(),
});
export type WebhookVerifyRequest = z.infer<typeof webhookVerifyRequestSchema>;
export const webhookVerifyResponseSchema = z.object({
  success: z.literal(true),
  payload: z.record(z.string(), z.unknown()),
});
export type WebhookVerifyResponse = z.infer<typeof webhookVerifyResponseSchema>;

export const publicInviteLinkSchema = inviteLinkSchema.extend({
  profile: publicProfileSchema,
  redemptions: publicProfileSchema.array(),
});

export interface PublicInviteLink extends InviteLink {
  profile: PublicProfile;
  redemptions: PublicProfile[];
}

export const muteParticipantRequestSchema = z.object({
  identity: z.string().uuid(),
  trackSid: z.string(),
});

export type MuteParticipantRequest = z.infer<
  typeof muteParticipantRequestSchema
>;

export const removeParticipantRequestSchema = z.object({
  identity: z.string().uuid(),
});

export type RemoveParticipantRequest = z.infer<
  typeof removeParticipantRequestSchema
>;

/** Sets or clears the room-wide host spotlight (LiveKit room metadata). */
export const jamSpotlightRequestSchema = z.object({
  identity: z.string().uuid().nullable(),
});

export type JamSpotlightRequest = z.infer<typeof jamSpotlightRequestSchema>;

export interface Thread extends PublicPost {
  children: Thread[];
}

export interface AudienceSetting {
  visibility: VisibilityType;
  groupId?: string | null;
  audience?: PublicProfile[] | null;
}

export const guestPassRequestSchema = z.object({
  displayName: z
    .string()
    .min(1, { message: ZOD_MESSAGE_CODES.required })
    .max(30),
  email: z.string().email({ message: ZOD_MESSAGE_CODES.emailInvalid }),
  resource: resourceSchema,
});
export type GuestPassRequest = z.infer<typeof guestPassRequestSchema>;

export const logRowSchema = z.object({
  level: z.string(),
  message: z.string(),
  timestamp: z.string().date(),
  meta: z.any(),
  namespace: z.string(),
});
export type LogRow = z.infer<typeof logRowSchema>;
export const successResponseSchema = z.object({
  success: z.literal(true),
});
export type SuccessResponse = z.infer<typeof successResponseSchema>;

/**
 * Success/failure envelope shared by endpoints whose handlers return
 * `{ success: true, ... }` on success and an error body on failure.
 *
 * `success` is optional on purpose: the error half of the envelope (the
 * server's error wire contract, see `apiErrorResponseBodySchema`) does not
 * always carry it — pre-normalization servers omit it entirely — while the
 * error `errorKey`/`message` fields are what the client resolves. Making
 * `success` optional lets this single type describe both halves without
 * lying about the error shape.
 *
 * The object is `.strict()`: with every field optional, a non-strict object
 * accepts *any* payload (Zod strips unknown keys) and would silently disable
 * the endpoint schema-drift pins that parse a foreign payload (e.g.
 * `{ ok: true }`) and expect a throw. Strictness keeps those pins live.
 */
export const successFailureResponseSchema = z
  .object({
    success: z.boolean().optional(),
    status: z.number().optional(),
    message: z.string().optional(),
    key: z.string().optional(),
    errorKey: z.string().optional(),
  })
  .strict();
export type SuccessFailureResponse = z.infer<
  typeof successFailureResponseSchema
>;

export const fetchUrlRequestSchema = z.object({
  url: z.url(),
});

export const fetchUrlReponseSchema = z.object({
  statusCode: z.number(),
  success: z.boolean(),
  data: z.object({
    image: z.string(),
    title: z.string(),
    description: z.string(),
    url: z.string(),
  }),
});

export type FetchUrlResponse = z.infer<typeof fetchUrlReponseSchema>;

export const loginRequestSchema = z.object({
  email: z.email({ message: ZOD_MESSAGE_CODES.emailInvalid }),
  password: z.string().min(8, {
    message: ZOD_MESSAGE_CODES.passwordMin,
  }),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export type FetchUrlRequest = z.infer<typeof fetchUrlRequestSchema>;

export const registerRequestSchema = z.object({
  handle: accountNameSchema,
  email: z.email({ message: ZOD_MESSAGE_CODES.emailInvalid }),
  password: z.string().min(8, { message: ZOD_MESSAGE_CODES.passwordMin }),
  displayName: profileDataSchema.shape.displayName,
  confirmPassword: z.string().optional(),
  privacyPolicyAccepted: z.boolean(),
  inviteCode: z.string().optional(),
  bot: profileDataSchema.shape.bot,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const registerFormSchema = registerRequestSchema
  .refine((data) => data.password === data.confirmPassword, {
    message: ZOD_MESSAGE_CODES.passwordMismatch,
    path: ['confirmPassword'],
  })
  .refine((data) => data.privacyPolicyAccepted, {
    message: ZOD_MESSAGE_CODES.privacyAgree,
    path: ['privacyPolicyAccepted'],
  });
export const createGroupRequestSchema = groupDataSchema.extend({
  members: publicProfileSchema.array().optional(),
});
export type CreateGroupRequest = z.infer<typeof createGroupRequestSchema>;

export const requestResetPasswordRequestSchema = z.object({
  email: z.string().email({ message: ZOD_MESSAGE_CODES.emailInvalid }),
});
export type RequestResetPasswordRequest = z.infer<
  typeof requestResetPasswordRequestSchema
>;

export const resetPasswordRequestSchema = z.object({
  password: z.string().min(8, { message: ZOD_MESSAGE_CODES.passwordMin }),
  confirmPassword: z.string().optional(),
});
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

export const resetPasswordFormSchema = resetPasswordRequestSchema.refine(
  (data) => data.password === data.confirmPassword,
  {
    message: ZOD_MESSAGE_CODES.passwordMismatch,
    path: ['confirmPassword'],
  },
);

export const validateEmailQuerySchema = z.object({
  token: z.string().min(1),
});
export type ValidateEmailQuery = z.infer<typeof validateEmailQuerySchema>;

export const tokenResponseSchema = z.object({
  success: z.literal(true),
  token: z.string(),
  checkoutUrl: z.string().optional(),
});
export type TokenResponse = z.infer<typeof tokenResponseSchema>;

export const jamTokenResponseSchema = tokenResponseSchema.extend({
  livekitUrl: z.string(),
});
export type JamTokenResponse = z.infer<typeof jamTokenResponseSchema>;

// The calendar-feed mint returns no `checkoutUrl`; a dedicated shape keeps
// the endpoint's contract exact.
export const calendarFeedTokenResponseSchema = z.object({
  success: z.literal(true),
  token: z.string(),
});
export type CalendarFeedTokenResponse = z.infer<
  typeof calendarFeedTokenResponseSchema
>;

/**
 * Waiting-room entry as stored in Redis and streamed to moderators: the
 * profile's `displayName` (or `handle` when absent) keyed by `profile.id`.
 * The admission path re-fetches the full profile by id, so the queue never
 * carries the full object.
 */
export const jamWaitingRoomEntrySchema = z.object({
  displayName: z.string().optional(),
});
export type JamWaitingRoomEntry = z.infer<typeof jamWaitingRoomEntrySchema>;

/** A waiting-room entry resolved for UI: the profile id (the record key) plus display name. */
export type JamWaitingProfile = {
  id: string;
  displayName?: string;
};

/** The waiting-room join stream emits either the admittance token or a denial. */
export const jamWaitingRoomJoinEventSchema = z.union([
  jamTokenResponseSchema,
  z.object({ denied: z.literal(true) }),
]);
export type JamWaitingRoomJoinEvent = z.infer<
  typeof jamWaitingRoomJoinEventSchema
>;

export interface Credentials {
  token: string;
  /** Set when the token came from the OAuth flow; renewed via the token endpoint. */
  refreshToken?: string;
  clientId?: string;
}

const focusCoordinatesPattern = /^-?\d+,-?\d+$/;

// NOTE: `file` / `thumbnail` accept a `File` (browser) or any
// multipart body — modelled as `z.any()` for the API contract so the OpenAPI
// generator can produce a binary content schema. Handlers should runtime-check
// they actually got a `File` / `Blob` instance.
export const mediaStorageRequestSchema = z.object({
  description: z.string().optional(),
  file: z.any().openapi({
    type: 'string',
    format: 'binary',
  }) as unknown as z.ZodType<File>,
  thumbnail: z
    .any()
    .optional()
    .openapi({ type: 'string', format: 'binary' }) as unknown as z.ZodType<
    File | undefined
  >,
  usage: z.string(),
  focus: z
    .string()
    .regex(focusCoordinatesPattern, ZOD_MESSAGE_CODES.focusCoordinates)
    .optional(),
});
export type MediaStorageRequest = z.infer<typeof mediaStorageRequestSchema>;
// `z.input` widens `z.any()` to `unknown`, which is incompatible with the
// `FormDataSource` constraint used by `@openpeepshq/fetch-client`. We retain the
// pre-transform `focus` input but pin `file` / `thumbnail` to the binary types
// that the client actually sends.
export type MediaStorageRequestInput = Omit<
  z.input<typeof mediaStorageRequestSchema>,
  'file' | 'thumbnail'
> & {
  file: File;
  thumbnail?: File;
};

export const mediaProgressEventSchema = z
  .object({
    mediaAttachment: mediaAttachmentSchema,
    progressPercent: z.number().min(0).max(100),
    estimatedRemainingMs: z.number().optional(),
  })
  .openapi('MediaProgressEvent');
// Using a manual type because `modelSchema(...)` widens to `ZodObject<ZodRawShape>`
// and loses the precise field types when inferred via `z.infer`.
export type MediaProgressEvent = {
  mediaAttachment: MediaAttachment;
  progressPercent: number;
  estimatedRemainingMs?: number;
};

export const mediaStreamStatusSchema = z
  .enum(['processing', 'ready', 'error'])
  .openapi('MediaStreamStatus');
export type MediaStreamStatus = z.infer<typeof mediaStreamStatusSchema>;

export const mediaStreamSchema = z
  .object({
    storageId: z.string(),
    status: mediaStreamStatusSchema,
    error: z.string().optional(),
  })
  .openapi('MediaStream');
export type MediaStream = z.infer<typeof mediaStreamSchema>;

export const mediaStreamRequestSchema = z
  .object({
    url: z.string().url(),
  })
  .openapi('MediaStreamRequest');
export type MediaStreamRequest = z.infer<typeof mediaStreamRequestSchema>;

export const updateProfileRequestSchema = profileDataSchema
  .omit({ pinnedPostId: true })
  .partial({
    handle: true,
  })
  .superRefine((value, ctx) => {
    if (value.handle === undefined || value.type === 'federated') return;
    const result = accountNameSchema.safeParse(value.handle);
    if (result.success) return;
    ctx.addIssue({
      code: 'custom',
      path: ['handle'],
      message:
        result.error.issues[0]?.message ??
        'Handle must be 1–16 characters: letters, numbers, underscores, or hyphens (no spaces or punctuation)',
    });
  });
export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;

export const updateAccountPasswordRequestSchema = z.object({
  email: z.string().email().optional(),
  newPassword: z.preprocess(
    (s) => s || undefined,
    z.string().min(8, { message: ZOD_MESSAGE_CODES.passwordMin }).optional(),
  ),
  oldPassword: z.string().min(8, { message: ZOD_MESSAGE_CODES.passwordMin }),
  confirmPassword: z.preprocess(
    (s) => s || undefined,
    z.string().min(8, { message: ZOD_MESSAGE_CODES.passwordMin }).optional(),
  ),
});
export type UpdateAccountPasswordRequest = z.infer<
  typeof updateAccountPasswordRequestSchema
>;
export const deleteAccountRequestSchema = z.object({
  password: z.string().min(1, {
    message: ZOD_MESSAGE_CODES.required,
  }),
});
export type DeleteAccountRequest = z.infer<typeof deleteAccountRequestSchema>;
export const updateAccountPasswordFormSchema =
  updateAccountPasswordRequestSchema
    .refine((data) => data.newPassword === data.confirmPassword, {
      message: ZOD_MESSAGE_CODES.passwordMismatch,
      path: ['confirmPassword'],
    })
    .refine((data) => data.oldPassword, {
      message: ZOD_MESSAGE_CODES.passwordRequiredOld,
      path: ['__form__'],
    });

export const updateAccountEmailRequestSchema = z.object({
  newEmail: z.email({ message: ZOD_MESSAGE_CODES.emailInvalid }),
  oldEmail: z.email({ message: ZOD_MESSAGE_CODES.emailInvalid }),
});

export type UpdateAccountEmailRequest = z.infer<
  typeof updateAccountEmailRequestSchema
>;

export const geocodingResultSchema = z.object({
  name: z.string(),
  bbox: latLngSchema.array().length(2),
  center: latLngSchema,
  icon: z.string().optional(),
  properties: z.record(z.string(), z.any()).optional(),
});
export type GeocodingResult = z.infer<typeof geocodingResultSchema>;

export const reportCreationDataSchema = z.object({
  report: reportDataSchema,
  profileId: z.string(),
  postIds: z.string().array(),
});
export type ReportCreationData = z.infer<typeof reportCreationDataSchema>;

export const jamStateSchema = z.object({
  active: z.boolean(),
  participants: z.uuid().array(),
  /** Count of hidden `EG_` sessions (observer links, recording/RTMP egress). */
  observers: z.number().optional(),
});
export type JamState = z.infer<typeof jamStateSchema>;

export const publicReportSchema = reportSchema.extend({
  reporterProfile: publicProfileSchema,
  reportedProfile: publicProfileSchema,
  reportedPosts: z.array(publicPostSchema),
});
export type PublicReport = Report & {
  reporterProfile: PublicProfile;
  reportedProfile: PublicProfile;
  reportedPosts: PublicPost[];
};

export const chronologicalInfiniteQueryParamsSchema = z.object({
  start: z.string().optional(),
  limit: z.coerce.number().optional(),
  format: z.enum(['threaded', 'linear']).optional(),
  groupId: z.string().optional(),
  /** Query-string flag; fetch params only allow string | number. */
  ungrouped: z.literal('true').optional(),
});
export type ChronologicalInfiniteQueryParams =
  | z.infer<typeof chronologicalInfiniteQueryParamsSchema>
  | undefined;

/**
 * Notifications feed query. `excludeTypes` is comma-joined because fetch
 * query params only allow string | number; the server splits it back.
 */
export type NotificationFeedQueryParams = ChronologicalInfiniteQueryParams &
  NotificationFeedExcludeTypesQuery;

/**
 * The `excludeTypes` query param of the notifications feed `GET` and the
 * mark-all-seen `PUT`, shared by both client endpoint declarations so the two
 * can't drift from each other or from `excludeTypesQuerySchema` (whose parse
 * consumes exactly this comma-joined string).
 */
export type NotificationFeedExcludeTypesQuery = { excludeTypes?: string };

/**
 * Server-side schema for the notifications `excludeTypes` query param. The
 * client sends a comma-joined string (fetch query params only allow
 * string | number); this splits it back into a list of type keys. Shared by
 * the feed `GET` and the mark-all-seen `PUT` so the two can't drift.
 *
 * The parse must be idempotent: Riddl validates the query before the handler
 * and the handlers re-parse the already-parsed value, so the second pass sees
 * the array this transform produces. Accepting the array (union) in addition
 * to the string keeps both passes stable; a plain `z.string()` would reject
 * the array and 500 the endpoint.
 */
export const excludeTypesQuerySchema = z
  .union([z.string(), z.array(z.string())])
  .transform((value) =>
    (Array.isArray(value) ? value : value.split(',')).filter(Boolean),
  )
  .optional();

export const offsetInfiniteQueryParamsSchema = z.object({
  // Feed and search endpoints pass these straight into SQL LIMIT/OFFSET, so
  // out-of-range values must fail validation here — a negative offset would
  // otherwise reach Postgres and 500 (issue #2236). The omitted-param defaults
  // match the event/Jam feed core defaults (100 / EVENT_RANGE_DEFAULT_LIMIT);
  // the search finders default to 15, so an omitted limit there now fetches
  // 100 (latent — in-repo search callers always pass an explicit limit).
  offset: z.coerce.number().int().min(0).optional().default(0),
  limit: z.coerce.number().int().min(1).max(1000).optional().default(100),
});
// Request shape (not the parse output): offset/limit are optional because the
// infinite-offset hooks manage offset per page and callers omit limit to use
// the server default. The schema above still validates and defaults them at
// the API edge (issue #2236).
export type OffsetInfiniteQueryParams =
  | {
      offset?: number;
      limit?: number;
    }
  | undefined;

/** Span cap of the date-range event feeds (events calendar). */
export const EVENT_RANGE_MAX_SPAN_MS = 62 * 24 * 60 * 60 * 1000;

/** Default page size of the date-range event feeds (events calendar). */
export const EVENT_RANGE_DEFAULT_LIMIT = 500;

/** Query params of the date-range event feeds (events calendar). */
export const eventRangeQueryParamsSchema = z
  .object({
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
    // Same SQL LIMIT/OFFSET exposure as the offset feeds (issue #2236). The
    // default matches EVENT_RANGE_DEFAULT_LIMIT above.
    offset: z.coerce.number().int().min(0).optional().default(0),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .optional()
      .default(EVENT_RANGE_DEFAULT_LIMIT),
  })
  .refine(
    (value) =>
      new Date(value.from).getTime() < new Date(value.to).getTime() &&
      new Date(value.to).getTime() - new Date(value.from).getTime() <=
        EVENT_RANGE_MAX_SPAN_MS,
    { message: 'from < to with a span of at most 62 days' },
  );
// Request shape: offset/limit are optional so callers can rely on the
// schema defaults (offset 0, limit EVENT_RANGE_DEFAULT_LIMIT).
export type EventRangeQueryParams = {
  from: string;
  to: string;
  offset?: number;
  limit?: number;
};

export const searchResultItemSchema = (baseSchema: z.ZodType) =>
  z.object({
    score: z.number(),
    data: baseSchema,
  });
export type SearchResultItem<T> = {
  score: number;
  data: T;
};
export const searchResultSchema = (baseSchema: z.ZodType) =>
  searchResultItemSchema(baseSchema).array();
export type SearchResult<T> = SearchResultItem<T>[];

export const searchResultCountsSchema = z.object({
  groups: z.number(),
  profiles: z.number(),
  posts: z.number(),
  events: z.number(),
  jams: z.number(),
});
export type SearchResultCounts = z.infer<typeof searchResultCountsSchema>;

// Counts are returned for the whole search, not paginated, so the endpoint
// only validates the query string (issue #2236, review follow-up) — the
// offset/limit paging params are dropped. The parse must survive a second
// pass on already-parsed values (Riddl validates before the handler, which
// re-parses) — the plain object stays stable under that, as
// `excludeTypesQuerySchema` documents.
export const searchResultCountsQuerySchema = z.object({
  q: z.string().min(3),
});
export type SearchResultCountsQueryParams = {
  q: string;
};

export const directMessageSearchHitSchema = z.object({
  conversationId: z.uuid(),
  message: publicPostSchema,
});
export type DirectMessageSearchHit = z.infer<
  typeof directMessageSearchHitSchema
>;

// Plain object schema — used as API contract & in OpenAPI generation. Cross-
// field validation lives on `postCreationDataFormSchema` below to keep this
// schema introspectable by zod-to-openapi (which can't walk zod-4 `.refine()`
// wrappers, as they appear as a `ZodCustom` with `def.type === 'custom'`).
export const postCreationDataSchema = z.object({
  visibility: visibilityTypeSchema,
  type: postTypeSchema,
  data: postDataInputUnionSchema,
  inReplyToId: z.uuid().nullable().optional(),
  mentions: mentionWithPublicProfileSchema.array().nullable().optional(),
  audience: publicProfileSchema.array().nullable().optional(),
  groupId: z.uuid().nullable().optional(),
  reportId: z.uuid().nullable().optional(),
  capabilitiesNeeded: z.string().array().nullable().optional(),
  /**
   * Composer-side poll stash: the structural poll fields (`options`,
   * `expiresAt`, `multiple`, `votersVisible`) that `toNote` captures when a
   * poll draft is switched away so `toQuestion` can restore them on the
   * reverse switch. Client-side only, never set by the server, and never
   * persisted: the `POST /posts` handler parses the stored record with
   * `postDataSchema`, which has no `questionDraft` key, so the parse
   * strips it.
   */
  questionDraft: questionSchema.partial().optional(),
  /** Save as an unpublished draft instead of publishing (default: publish). */
  draft: z.boolean().optional(),
});

export type PostCreationData = z.infer<typeof postCreationDataSchema>;

export const postCreationDataFormSchema = postCreationDataSchema
  .refine(
    (data) => {
      if (data.type !== 'event') return true;
      if (data.data.type !== 'event') return true;
      return !!data.data.name;
    },
    {
      message: 'Name is required',
      path: ['data', 'name'],
    },
  )
  .refine(
    (data) => {
      if (data.type !== 'event') return true;
      if (data.data.type !== 'event') return true;

      const { start, end } = data.data;

      if (end && start && new Date(end) < new Date(start)) {
        return false;
      }

      return true;
    },
    {
      message: 'End date cannot be before start date',
      path: ['data', 'end'],
    },
  );

const answerWithPublicProfileSchema = answerSchema.extend({
  profile: publicProfileSchema,
});
export type AnswerWithPublicProfile = z.infer<
  typeof answerWithPublicProfileSchema
>;

export const paymentCheckoutSchema = successFailureResponseSchema.extend({
  url: z.url().nullable(),
});
export type PaymentCheckoutResponse = z.infer<typeof paymentCheckoutSchema>;

export const jamObserverResponseSchema = z.object({
  path: z.string().optional(),
});

export type JamObserverResponseData = z.infer<typeof jamObserverResponseSchema>;

export const jamRtmpStreamRequestSchema = z.object({
  url: z.string().min(1),
  streamKey: z.string().min(1),
});
export type JamRtmpStreamRequest = z.infer<typeof jamRtmpStreamRequestSchema>;

export const jamRtmpStreamResponseSchema = z.object({
  id: z.string(),
  status: jamRecordingStatusSchema,
  destinationHost: z.string().optional(),
  egressId: z.string().optional(),
});
export type JamRtmpStreamResponse = z.infer<typeof jamRtmpStreamResponseSchema>;

export const accessTokenCreationDataSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  scopes: z.array(scopeSchema).optional(),
  expirationTime: z.string(),
});
export type AccessTokenCreationData = z.infer<
  typeof accessTokenCreationDataSchema
>;
